import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { CarpenterSidebar } from "./carpenter-sidebar";

vi.mock("next/navigation", () => ({
  usePathname: () => "/mine-projekter",
}));

vi.mock("@/app/actions", () => ({
  signOutAction: vi.fn(),
}));

const brandingProps = { orgName: "Acme Byg", orgLogoUrl: null };

describe("CarpenterSidebar", () => {
  beforeEach(() => {
    cleanup();
  });

  it("marks the current section as active", () => {
    render(<CarpenterSidebar {...brandingProps} />);
    const projectsLink = screen.getByText("Projekter").closest("a");
    expect(projectsLink).toHaveClass("text-primary");
  });

  it("renders all eight carpenter sections", () => {
    render(<CarpenterSidebar {...brandingProps} />);
    for (const label of ["Hjem", "Kalender", "Projekter", "Timer", "Materialer", "Beskeder", "Kontakter", "Indstillinger"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("shows an unread dot on Beskeder only when there are unread messages", () => {
    const { rerender } = render(<CarpenterSidebar {...brandingProps} hasUnreadMessages={false} />);
    expect(screen.getByText("Beskeder").closest("a")!.querySelector('[aria-label="Ulæste beskeder"]')).not.toBeInTheDocument();

    rerender(<CarpenterSidebar {...brandingProps} hasUnreadMessages={true} />);
    expect(screen.getByText("Beskeder").closest("a")!.querySelector('[aria-label="Ulæste beskeder"]')).toBeInTheDocument();
  });

  it("renders a sign-out button in the footer", () => {
    render(<CarpenterSidebar {...brandingProps} />);
    expect(screen.getByText("Log ud").closest("button")).toHaveAttribute("type", "submit");
  });

  it("stays off-canvas by default (mobile) and slides in when open", () => {
    const { rerender } = render(<CarpenterSidebar {...brandingProps} open={false} />);
    expect(screen.getByRole("navigation")).toHaveClass("-translate-x-full");

    rerender(<CarpenterSidebar {...brandingProps} open={true} />);
    expect(screen.getByRole("navigation")).toHaveClass("translate-x-0");
  });

  it("shows a backdrop only while open, and closing it calls onClose", () => {
    const onClose = vi.fn();
    const backdropSelector = '.fixed.inset-0.bg-black\\/40[aria-hidden="true"]';
    const { rerender } = render(<CarpenterSidebar {...brandingProps} open={false} onClose={onClose} />);
    expect(document.querySelector(backdropSelector)).not.toBeInTheDocument();

    rerender(<CarpenterSidebar {...brandingProps} open={true} onClose={onClose} />);
    const backdrop = document.querySelector(backdropSelector)!;
    expect(backdrop).toBeInTheDocument();
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes the drawer when a nav link is clicked", () => {
    const onClose = vi.fn();
    render(<CarpenterSidebar {...brandingProps} open={true} onClose={onClose} />);
    fireEvent.click(screen.getByText("Hjem"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes the drawer from its own close button", () => {
    const onClose = vi.fn();
    render(<CarpenterSidebar {...brandingProps} open={true} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText("Luk menu"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders the organization's own name/logo via OrgLogo", () => {
    render(<CarpenterSidebar orgName="Acme Byg" orgLogoUrl={null} />);
    expect(screen.getByText("Simpledesk")).toBeInTheDocument();
  });
});
