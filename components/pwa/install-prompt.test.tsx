import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { InstallPrompt } from "./install-prompt";

const STORAGE_KEY = "pwa-install-prompt-status";

function fireBeforeInstallPrompt(outcome: "accepted" | "dismissed" = "accepted") {
  const event = new Event("beforeinstallprompt", { cancelable: true });
  Object.assign(event, {
    prompt: () => Promise.resolve(),
    userChoice: Promise.resolve({ outcome, platform: "web" }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("InstallPrompt", () => {
  it("shows the install banner when beforeinstallprompt fires", () => {
    render(<InstallPrompt />);
    expect(screen.queryByText(/installer appen/i)).not.toBeInTheDocument();

    fireBeforeInstallPrompt();

    expect(screen.getByText(/installer appen/i)).toBeInTheDocument();
  });

  it("does not render if already dismissed this browser (localStorage flag set)", () => {
    localStorage.setItem(STORAGE_KEY, "dismissed");
    render(<InstallPrompt />);

    fireBeforeInstallPrompt();

    expect(screen.queryByText(/installer appen/i)).not.toBeInTheDocument();
  });

  it("sets the dismissed flag and hides when the user dismisses it", () => {
    render(<InstallPrompt />);
    fireBeforeInstallPrompt();
    expect(screen.getByText(/installer appen/i)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Luk"));

    expect(screen.queryByText(/installer appen/i)).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("dismissed");
  });

  it("persists the dismissed flag when the user declines via the native browser install chooser", async () => {
    render(<InstallPrompt />);
    fireBeforeInstallPrompt("dismissed");
    expect(screen.getByText(/installer appen/i)).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByText("Installer"));
    });

    expect(screen.queryByText(/installer appen/i)).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("dismissed");
  });
});
