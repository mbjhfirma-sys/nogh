import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CustomerTabs } from "./customer-tabs";

function renderTabs() {
  return render(
    <CustomerTabs
      info={<p>Info-indhold</p>}
      kontakter={<p>Kontakter-indhold</p>}
      adresser={<p>Adresser-indhold</p>}
      noter={<p>Noter-indhold</p>}
      kommunikation={<p>Kommunikation-indhold</p>}
      projekter={<p>Projekter-indhold</p>}
    />
  );
}

describe("CustomerTabs", () => {
  it("renders all six tab labels", () => {
    renderTabs();
    expect(screen.getByText("Info")).toBeInTheDocument();
    expect(screen.getByText("Kontakter")).toBeInTheDocument();
    expect(screen.getByText("Adresser")).toBeInTheDocument();
    expect(screen.getByText("Noter")).toBeInTheDocument();
    expect(screen.getByText("Kommunikation")).toBeInTheDocument();
    expect(screen.getByText("Projekter")).toBeInTheDocument();
  });

  it("defaults to the first tab", () => {
    renderTabs();
    expect(screen.getByText("Info-indhold")).toBeInTheDocument();
    expect(screen.queryByText("Kontakter-indhold")).not.toBeInTheDocument();
  });

  it("switches tab on click", () => {
    renderTabs();
    fireEvent.click(screen.getByText("Kontakter"));
    expect(screen.getByText("Kontakter-indhold")).toBeInTheDocument();
    expect(screen.queryByText("Info-indhold")).not.toBeInTheDocument();
  });
});
