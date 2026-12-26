import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { WelcomeDialog } from "./welcome-dialog";

vi.mock("@/app/actions", () => ({
  markWelcomeSeenAction: vi.fn(),
}));

describe("WelcomeDialog branding", () => {
  it("falls back to the generic Simpledesk mark when orgLogoUrl is null", () => {
    render(<WelcomeDialog show orgName="Acme Byg" orgLogoUrl={null} />);
    expect(screen.getByText("Simpledesk")).toBeInTheDocument();
  });

  it("renders the organization's own logo when orgLogoUrl is set", () => {
    render(<WelcomeDialog show orgName="Acme Byg" orgLogoUrl="https://example.com/logo.png" />);
    const img = screen.getByAltText("Acme Byg");
    expect(img).toHaveAttribute("src", "https://example.com/logo.png");
  });
});
