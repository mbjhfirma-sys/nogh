import { describe, it, expect } from "vitest";
import { resolveSlugFromHost } from "./tenant-host";

describe("resolveSlugFromHost", () => {
  it("returns null for the bare production domain", () => {
    expect(resolveSlugFromHost("simpledesk.dk")).toBeNull();
  });
  it("returns null for www on the production domain", () => {
    expect(resolveSlugFromHost("www.simpledesk.dk")).toBeNull();
  });
  it("returns null for bare localhost with a port", () => {
    expect(resolveSlugFromHost("localhost:3000")).toBeNull();
  });
  it("returns null for a null host", () => {
    expect(resolveSlugFromHost(null)).toBeNull();
  });
  it("returns the slug for a production subdomain", () => {
    expect(resolveSlugFromHost("acme.simpledesk.dk")).toBe("acme");
  });
  it("returns the slug for a local dev subdomain", () => {
    expect(resolveSlugFromHost("acme.localhost:3000")).toBe("acme");
  });
});
