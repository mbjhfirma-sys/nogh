import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { OrgLogo } from "./org-logo";

describe("OrgLogo", () => {
  it("renders the organization's own logoUrl when set", () => {
    render(<OrgLogo name="Acme Byg" logoUrl="https://example.com/logo.png" />);
    const img = screen.getByAltText("Acme Byg");
    expect(img.tagName).toBe("IMG");
    expect(img).toHaveAttribute("src", "https://example.com/logo.png");
  });

  it("falls back to the generic Simpledesk mark when logoUrl is null", () => {
    render(<OrgLogo name="Acme Byg" logoUrl={null} />);
    expect(screen.queryByRole("img", { name: "Acme Byg" })).not.toBeInTheDocument();
    expect(screen.getByText("Simpledesk")).toBeInTheDocument();
  });
});
