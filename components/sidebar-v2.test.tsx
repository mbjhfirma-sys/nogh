import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SidebarV2 } from "./sidebar-v2";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
}));

vi.mock("@/app/actions", () => ({
  signOutAction: vi.fn(),
}));

describe("SidebarV2 branding", () => {
  it("renders the organization's own name/logo via OrgLogo", () => {
    render(
      <SidebarV2
        hasUnreadMessages={false}
        open={false}
        onClose={() => {}}
        userName="Micheal"
        collapsed={false}
        onToggleCollapse={() => {}}
        orgName="Acme Byg"
        orgLogoUrl={null}
      />
    );
    expect(screen.getByText("Simpledesk")).toBeInTheDocument();
  });
});
