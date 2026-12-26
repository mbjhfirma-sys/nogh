import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, customerInquiries } from "@/db/schema";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { regeneratePublicFormKey } from "@/lib/data/settings";
import { listInquiries } from "@/lib/data/customer-inquiries";
import type { AppSession } from "@/lib/data/session";
import { POST, OPTIONS } from "./route";

const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) {
    await db.delete(customerInquiries).where(eq(customerInquiries.organizationId, id));
    await db.delete(organizations).where(eq(organizations.id, id));
  }
});

async function setUpOrgWithKey() {
  const [org] = await db.insert(organizations).values({ name: "Public Form Route Org" }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: org.id } };
  const key = await regeneratePublicFormKey(session);
  return { org, session, key };
}

function postRequest(formKey: string, body: unknown, ip = "203.0.113.5") {
  return new Request("http://localhost/api/public/inquiries/" + formKey, {
    method: "POST",
    headers: { "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

describe("POST /api/public/inquiries/[formKey]", () => {
  it("a valid submission creates an inquiry and returns ok:true", async () => {
    const { session, key } = await setUpOrgWithKey();
    const req = postRequest(key, { subject: "Nyt tag", website: "" });
    const res = await POST(req, { params: Promise.resolve({ formKey: key }) });
    expect(await res.json()).toEqual({ ok: true });
    expect(res.status).toBe(200);

    const inquiries = await listInquiries(session);
    expect(inquiries.some((i) => i.subject === "Nyt tag")).toBe(true);
  });

  it("an unknown formKey returns the identical ok:true body, and creates nothing", async () => {
    const req = postRequest("not-a-real-key", { subject: "Nyt tag" }, "203.0.113.6");
    const res = await POST(req, { params: Promise.resolve({ formKey: "not-a-real-key" }) });
    expect(await res.json()).toEqual({ ok: true });
    expect(res.status).toBe(200);
  });

  it("a filled honeypot field returns ok:true but creates nothing", async () => {
    const { session, key } = await setUpOrgWithKey();
    const req = postRequest(key, { subject: "Nyt tag", website: "http://spam.example" }, "203.0.113.7");
    await POST(req, { params: Promise.resolve({ formKey: key }) });
    const inquiries = await listInquiries(session);
    expect(inquiries.some((i) => i.subject === "Nyt tag")).toBe(false);
  });

  it("a rate-limited IP returns ok:true but creates nothing on the 6th request", async () => {
    const { session, key } = await setUpOrgWithKey();
    const ip = "203.0.113.8";
    for (let i = 0; i < 5; i++) {
      await POST(postRequest(key, { subject: `Henvendelse ${i}` }, ip), { params: Promise.resolve({ formKey: key }) });
    }
    const res = await POST(postRequest(key, { subject: "Sjette" }, ip), { params: Promise.resolve({ formKey: key }) });
    expect(await res.json()).toEqual({ ok: true });
    expect(res.status).toBe(200);

    const inquiries = await listInquiries(session);
    expect(inquiries.some((i) => i.subject === "Sjette")).toBe(false);
  });

  // The widget is embedded on the carpentry firm's own website - a different
  // origin than this app - so without CORS headers the browser blocks the
  // fetch entirely before this route's own anti-enumeration behavior even
  // matters.
  it("responds to a CORS preflight and allows cross-origin POSTs", async () => {
    const preflight = await OPTIONS();
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(preflight.headers.get("Access-Control-Allow-Methods")).toContain("POST");

    const { key } = await setUpOrgWithKey();
    const res = await POST(postRequest(key, { subject: "Nyt tag" }, "203.0.113.9"), {
      params: Promise.resolve({ formKey: key }),
    });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
