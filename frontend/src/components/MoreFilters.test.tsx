import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MoreFilters } from "./MoreFilters";

const phone = () => vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
afterEach(() => vi.stubGlobal("matchMedia", undefined));

describe("MoreFilters", () => {
  it("shows the filters where they are on a desk screen", () => {
    render(<MoreFilters><label>Unit<select /></label></MoreFilters>);
    expect(screen.getByLabelText("Unit")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("folds them behind one button on a phone, and says how many are set", async () => {
    phone();
    render(<MoreFilters active={2}><label>Unit<select /></label></MoreFilters>);
    expect(screen.queryByLabelText("Unit")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Filters (2 on)" }));
    expect(screen.getByLabelText("Unit")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Hide filters" }));
    expect(screen.queryByLabelText("Unit")).not.toBeInTheDocument();
  });
});
