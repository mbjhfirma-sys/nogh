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
  it("returns null for a lookalike host that only ends in simpledesk.dk", () => {
    expect(resolveSlugFromHost("evilsimpledesk.dk")).toBeNull();
  });
  it("returns null for a subdomain of a lookalike of localhost", () => {
    expect(resolveSlugFromHost("foo.notlocalhost")).toBeNull();
  });
  it("returns null for a host that merely contains localhost", () => {
    expect(resolveSlugFromHost("notlocalhost.com")).toBeNull();
  });
  it("lowercases the slug from an uppercase production subdomain", () => {
    expect(resolveSlugFromHost("ACME.simpledesk.dk")).toBe("acme");
  });
  it("returns null when the subdomain label is empty", () => {
    expect(resolveSlugFromHost(".simpledesk.dk")).toBeNull();
  });
});
