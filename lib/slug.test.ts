import { describe, it, expect } from "vitest";
import { slugify } from "./slug";

describe("slugify", () => {
  it("lowercases and hyphenates spaces", () => {
    expect(slugify("Hansen Tømrer ApS")).toBe("hansen-toemrer-aps");
  });
  it("transliterates æ, ø, å", () => {
    expect(slugify("Åse & Søn")).toBe("aase-soen");
  });
  it("collapses runs of punctuation to one hyphen", () => {
    expect(slugify("A.B.C.  Byg---Co")).toBe("a-b-c-byg-co");
  });
  it("trims leading/trailing hyphens", () => {
    expect(slugify("-Byg!")).toBe("byg");
  });
  it("falls back to \"org\" for an empty result", () => {
    expect(slugify("!!!")).toBe("org");
  });
});
