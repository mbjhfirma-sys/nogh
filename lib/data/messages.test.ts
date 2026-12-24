import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import {
  sendMessage,
  getBroadcastMessages,
  getDirectMessages,
  listConversationsForOwner,
  getOwnerContact,
  markThreadRead,
  getUnreadSummary,
} from "./messages";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];

afterEach(async () => {
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("sendMessage / getBroadcastMessages", () => {
  it("lets the owner broadcast a message that any carpenter can read", async () => {
    const owner = await createTestUser({ role: "owner", name: "Test Owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await sendMessage(ownerSession(owner), { type: "broadcast", body: "Godmorgen alle sammen" });

    const asOwner = await getBroadcastMessages(ownerSession(owner));
    const asCarpenter = await getBroadcastMessages(carpenterSession(carpenter));
    expect(asOwner.some((m) => m.body === "Godmorgen alle sammen" && m.senderName === "Test Owner")).toBe(true);
    expect(asCarpenter.some((m) => m.body === "Godmorgen alle sammen")).toBe(true);
  });

  it("rejects a carpenter trying to broadcast", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(sendMessage(carpenterSession(carpenter), { type: "broadcast", body: "Hej" })).rejects.toThrow(
      "Not authorized"
    );
  });

  it("rejects a message with no body and no attachments", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(sendMessage(ownerSession(owner), { type: "broadcast" })).rejects.toThrow(
      "Skriv en besked eller vedhæft en fil"
    );
  });

  it("saves attachments alongside a message and returns them on read", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await sendMessage(ownerSession(owner), {
      type: "broadcast",
      body: "Se tegningen",
      attachments: [{ blobUrl: "https://example.com/plan.pdf", filename: "plan.pdf", contentType: "application/pdf" }],
    });

    const messages = await getBroadcastMessages(ownerSession(owner));
    const found = messages.find((m) => m.body === "Se tegningen");
    expect(found?.attachments).toEqual([
      expect.objectContaining({ filename: "plan.pdf", contentType: "application/pdf", blobUrl: "https://example.com/plan.pdf" }),
    ]);
  });
});

describe("sendMessage / getDirectMessages (direct)", () => {
  it("lets the owner and a carpenter exchange direct messages, each seeing both sides", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await sendMessage(ownerSession(owner), { type: "direct", recipientUserId: carpenter.id, body: "Kan du møde kl 7?" });
    await sendMessage(carpenterSession(carpenter), { type: "direct", recipientUserId: owner.id, body: "Ja, det kan jeg" });

    const fromOwnerView = await getDirectMessages(ownerSession(owner), carpenter.id);
    const fromCarpenterView = await getDirectMessages(carpenterSession(carpenter), owner.id);

    expect(fromOwnerView.map((m) => m.body)).toEqual(["Kan du møde kl 7?", "Ja, det kan jeg"]);
    expect(fromCarpenterView.map((m) => m.body)).toEqual(["Kan du møde kl 7?", "Ja, det kan jeg"]);
  });

  it("rejects a carpenter trying to open a thread with another carpenter", async () => {
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterB.id);

    await expect(getDirectMessages(carpenterSession(carpenterA), carpenterB.id)).rejects.toThrow("Not authorized");
    await expect(
      sendMessage(carpenterSession(carpenterA), { type: "direct", recipientUserId: carpenterB.id, body: "Hej" })
    ).rejects.toThrow("Not authorized");
  });

  it("keeps one carpenter's thread with the owner separate from another's", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterB.id);

    await sendMessage(ownerSession(owner), { type: "direct", recipientUserId: carpenterA.id, body: "Til A" });
    await sendMessage(ownerSession(owner), { type: "direct", recipientUserId: carpenterB.id, body: "Til B" });

    const threadA = await getDirectMessages(ownerSession(owner), carpenterA.id);
    const threadB = await getDirectMessages(ownerSession(owner), carpenterB.id);
    expect(threadA.map((m) => m.body)).toEqual(["Til A"]);
    expect(threadB.map((m) => m.body)).toEqual(["Til B"]);
  });
});

describe("listConversationsForOwner", () => {
  it("lists every carpenter with their most recent direct message, most recent first", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenterA = await createTestUser({ role: "carpenter", name: "Carpenter A" });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter", name: "Carpenter B" });
    cleanupUsers.push(carpenterB.id);

    await sendMessage(ownerSession(owner), { type: "direct", recipientUserId: carpenterA.id, body: "Første" });
    await sendMessage(carpenterSession(carpenterB), { type: "direct", recipientUserId: owner.id, body: "Anden, nyere" });

    const conversations = await listConversationsForOwner(ownerSession(owner));
    const a = conversations.find((c) => c.userId === carpenterA.id)!;
    const b = conversations.find((c) => c.userId === carpenterB.id)!;
    expect(a.lastMessage).toBe("Første");
    expect(a.lastMessageFromMe).toBe(true);
    expect(b.lastMessage).toBe("Anden, nyere");
    expect(b.lastMessageFromMe).toBe(false);
    // B's message came second, so B should be sorted before A (most recent first).
    expect(conversations.map((c) => c.userId).indexOf(carpenterB.id)).toBeLessThan(
      conversations.map((c) => c.userId).indexOf(carpenterA.id)
    );
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(listConversationsForOwner(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
  });
});

describe("getOwnerContact", () => {
  it("returns an owner for a carpenter to message", async () => {
    // Doesn't assert *which* owner: the dev DB may already have a real seeded
    // owner alongside this test's, and getOwnerContact makes no ordering
    // promise between them (the real app only ever has one).
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    const contact = await getOwnerContact(carpenterSession(carpenter));
    expect(contact).not.toBeNull();
    expect(typeof contact?.id).toBe("number");
  });

  it("rejects an owner session", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(getOwnerContact(ownerSession(owner))).rejects.toThrow("Not authorized");
  });
});

describe("markThreadRead / getUnreadSummary", () => {
  it("counts a new direct message as unread for the recipient until they mark the thread read", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await sendMessage(ownerSession(owner), { type: "direct", recipientUserId: carpenter.id, body: "Hej" });

    const beforeRead = await getUnreadSummary(carpenterSession(carpenter));
    expect(beforeRead.directUnreadByUserId[owner.id]).toBe(1);
    expect(beforeRead.totalUnreadCount).toBeGreaterThanOrEqual(1);

    await markThreadRead(carpenterSession(carpenter), owner.id);

    const afterRead = await getUnreadSummary(carpenterSession(carpenter));
    expect(afterRead.directUnreadByUserId[owner.id] ?? 0).toBe(0);
  });

  it("never counts the caller's own sent messages as unread for themself", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await sendMessage(ownerSession(owner), { type: "direct", recipientUserId: carpenter.id, body: "Fra mig" });

    const ownerSummary = await getUnreadSummary(ownerSession(owner));
    expect(ownerSummary.directUnreadByUserId[carpenter.id] ?? 0).toBe(0);
  });

  it("marks a broadcast read relative to however many broadcasts already existed", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    const before = await getUnreadSummary(carpenterSession(carpenter));
    await sendMessage(ownerSession(owner), { type: "broadcast", body: "Nyt opslag" });
    const afterSend = await getUnreadSummary(carpenterSession(carpenter));
    expect(afterSend.broadcastUnreadCount).toBe(before.broadcastUnreadCount + 1);

    await markThreadRead(carpenterSession(carpenter), null);
    const afterRead = await getUnreadSummary(carpenterSession(carpenter));
    expect(afterRead.broadcastUnreadCount).toBe(0);
  });

  it("keeps each carpenter's direct thread with the owner counted separately", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterB.id);

    await sendMessage(carpenterSession(carpenterA), { type: "direct", recipientUserId: owner.id, body: "Fra A" });
    await sendMessage(carpenterSession(carpenterB), { type: "direct", recipientUserId: owner.id, body: "Fra B" });

    await markThreadRead(ownerSession(owner), carpenterA.id);

    const summary = await getUnreadSummary(ownerSession(owner));
    expect(summary.directUnreadByUserId[carpenterA.id] ?? 0).toBe(0);
    expect(summary.directUnreadByUserId[carpenterB.id]).toBe(1);
  });
});

describe("organization isolation", () => {
  const cleanupUsers: number[] = [];
  const cleanupOrgs: number[] = [];

  afterEach(async () => {
    const userIds = cleanupUsers.splice(0);
    const orgIds = cleanupOrgs.splice(0);
    await Promise.all(userIds.map(deleteTestUser));
    // Orgs last: the users above still reference their organization_id row
    // until their own deletes above have committed.
    await Promise.all(orgIds.map((id) => db.delete(organizations).where(eq(organizations.id, id))));
  });

  async function createOrgBFixtures() {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (messages.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const carpenterB = await createTestUser({ role: "carpenter", name: "Org B Carpenter", organizationId: orgB.id });
    cleanupUsers.push(carpenterB.id);
    return { orgB, ownerB, carpenterB };
  }

  it("never lets a direct message or its attachment leak across organizations, even when the other organization's id is guessed", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const { ownerB, carpenterB } = await createOrgBFixtures();

    await sendMessage(ownerSession(owner), {
      type: "direct",
      recipientUserId: carpenter.id,
      body: "Kun til mit team",
      attachments: [{ blobUrl: "https://example.com/a.pdf", filename: "a.pdf", contentType: "application/pdf" }],
    });

    // Org B's owner guessing org A's carpenter's id must look exactly like a
    // nonexistent user - not "exists, but the thread happens to be empty".
    await expect(getDirectMessages(ownerSession(ownerB), carpenter.id)).rejects.toThrow("Bruger findes ikke");

    // Even opening a thread with org B's own (real) carpenter never surfaces
    // org A's message body or its attachment.
    const orgBOwnThread = await getDirectMessages(ownerSession(ownerB), carpenterB.id);
    expect(orgBOwnThread.some((m) => m.body === "Kun til mit team")).toBe(false);
    expect(orgBOwnThread.flatMap((m) => m.attachments).some((a) => a.filename === "a.pdf")).toBe(false);
  });

  it("rejects sendMessage to a recipient id from another organization as if the recipient didn't exist", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenterB } = await createOrgBFixtures();

    await expect(sendMessage(ownerSession(owner), { type: "direct", recipientUserId: carpenterB.id, body: "Hej" })).rejects.toThrow(
      "Modtager findes ikke"
    );
  });

  it("never surfaces another organization's broadcasts, carpenters, or owner contact", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const { ownerB, carpenterB } = await createOrgBFixtures();

    await sendMessage(ownerSession(ownerB), { type: "broadcast", body: "Kun til Org B" });
    const broadcasts = await getBroadcastMessages(ownerSession(owner));
    expect(broadcasts.some((m) => m.body === "Kun til Org B")).toBe(false);

    const conversations = await listConversationsForOwner(ownerSession(owner));
    expect(conversations.some((c) => c.userId === carpenterB.id)).toBe(false);

    const contact = await getOwnerContact(carpenterSession(carpenter));
    expect(contact?.id).not.toBe(ownerB.id);
  });
});
