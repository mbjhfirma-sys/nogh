import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/data/qa-checklists", () => ({ getQaChecklistByToken: vi.fn() }));
vi.mock("@/components/qa/sign-form", () => ({ SignForm: () => null }));

import { getQaChecklistByToken } from "@/lib/data/qa-checklists";
import { generateMetadata } from "./page";
import QaChecklistNotFound, { metadata as notFoundMetadata } from "../not-found";

const props = (token: string) => ({ params: Promise.resolve({ token }) });

describe("public QA checklist page metadata", () => {
  beforeEach(() => {
    vi.mocked(getQaChecklistByToken).mockReset();
  });

  it("is titled with the organization and project the report is from", async () => {
    vi.mocked(getQaChecklistByToken).mockResolvedValue({
      organizationName: "Hansens Snedkeri",
      projectName: "Søndervænget",
      version: 1,
    } as never);

    const metadata = await generateMetadata(props("tok"));

    expect(metadata.title).toBe("Kvalitetssikringsrapport fra Hansens Snedkeri");
    expect(metadata.description).toBe("Søndervænget, version 1");
  });

  it("falls back to a generic title for an unknown token, and when the lookup fails", async () => {
    vi.mocked(getQaChecklistByToken).mockResolvedValueOnce(null);
    expect((await generateMetadata(props("unknown"))).title).toBe("Kvalitetssikring");

    vi.mocked(getQaChecklistByToken).mockRejectedValueOnce(new Error("db down"));
    expect((await generateMetadata(props("broken"))).title).toBe("Kvalitetssikring");
  });
});

describe("public QA checklist not-found page", () => {
  it("explains a dead link in Danish", () => {
    render(<QaChecklistNotFound />);
    expect(screen.getByRole("heading", { name: "Rapporten findes ikke" })).toBeInTheDocument();
    expect(screen.getByText(/nyere version/)).toBeInTheDocument();
    expect(notFoundMetadata.title).toBe("Kvalitetssikring");
  });
});
