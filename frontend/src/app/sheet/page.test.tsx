import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DailySheetPage from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }), usePathname: () => "/sheet" }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: 3, role: "CASHIER" } }) }));

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
const line = (number: number, product: number, details: string, price: string, stock: string) => ({
  number, product, details, unit: "Bottle", opening: stock, purchases: "0", total_stock: stock, sales: "0", closing_stock: stock,
  sales_price: price, total_sales: "0", stock: "0", other_movements: "0", recorded_sales_value: "0", differs_from_recorded: false,
});
const sheet = {
  date: "2026-12-01", source: "LIVE", note: "Today.", totals: {}, previous_date: null, next_date: null,
  columns: [{ key: "number", label: "S/N" }, { key: "details", label: "Details" }, { key: "closing_stock", label: "Closing stock" }],
  lines: [line(1, 7, "Konyagi", "4500", "30"), line(2, 8, "Safari", "2000", "5")],
  lines_with_other_movements: 0, lines_differing_from_recorded: 0, lines_where_formula_differs: 0,
};
const crate = { id: 9, name: "Crate", factor: "12.000", selling_price: "50000.00", is_verified: true, is_active: true };
const sale = {
  id: 1, receipt_number: "MB-20261201-0001", status: "COMPLETED", total: "15000.00", change_due: "0.00", created_at: "2026-12-01T09:00:00Z", cashier_name: "Asha",
  items: [{ id: 1, product: 7, product_name: "Konyagi", unit_name: "Bottle", quantity: "2.000", unit_price: "4500.00", line_total: "9000.00" },
          { id: 2, product: 8, product_name: "Safari", unit_name: "Bottle", quantity: "3.000", unit_price: "2000.00", line_total: "6000.00" }],
  payments: [],
};

let salePosts: { request_key: string; items: unknown[] }[];
let saleResponder: () => Promise<Response>;

beforeEach(() => {
  window.sessionStorage.clear();
  document.cookie = "csrftoken=test-token";
  salePosts = [];
  saleResponder = () => json(sale, 201);
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url.includes("/sales/") && init?.method === "POST") { salePosts.push(JSON.parse(String(init.body))); return saleResponder(); }
    if (url.includes("/daily-sheet/")) return json(sheet);
    if (url.includes("/day/current/")) return json({ today: "2026-12-01", shift: { id: 4 } });
    if (url.includes("/products/7/")) return json({ id: 7, units: [crate] });
    if (url.includes("/products/8/")) return json({ id: 8, units: [] });
    if (url.includes("/payment-methods/")) return json([{ id: 1, code: "cash", name: "Cash", icon: "cash", is_cash: true, requires_provider: false, is_active: true, providers: [] }]);
    if (url.includes("/settings/")) return json({ split_payments_enabled: false });
    if (url.includes("/empty-profit-cells/")) return json({ cells: [], count: 0, awaiting_review: 0 });
    return json({ message: "not mocked" }, 404);
  }));
});

afterEach(() => vi.stubGlobal("matchMedia", undefined));

type User = ReturnType<typeof userEvent.setup>;
async function add(user: User, product: string, quantity: string) {
  await user.type(await screen.findByLabelText(`Quantity of ${product} sold`), quantity);
  await user.click(screen.getByRole("button", { name: `Add ${product} to the sale` }));
}
const cart = () => screen.getByRole("region", { name: "Current sale" });
const total = () => within(cart()).getByTestId("cart-total");
const takePayment = () => screen.getByRole("button", { name: /^Take payment/ });

async function payAndSave(user: User) {
  await user.click(takePayment());
  // the button is usable once the payment methods have arrived
  const save = await screen.findByRole("button", { name: /^Save sale/ });
  await waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
}

describe("selling several products from the Daily Sheet", () => {
  it("collects products, lets them be changed and removed, and keeps the total right", async () => {
    const user = userEvent.setup();
    render(<DailySheetPage />);
    await add(user, "Konyagi", "2");
    await add(user, "Safari", "3");
    expect(total()).toHaveTextContent("TZS 15,000");
    expect(screen.getByLabelText("Quantity of Konyagi sold")).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "One more Konyagi (Bottle)" }));
    expect(total()).toHaveTextContent("TZS 19,500");
    const quantity = screen.getByLabelText("Quantity of Safari (Bottle) in this sale");
    await user.clear(quantity);
    expect(takePayment()).toBeDisabled();
    await user.type(quantity, "1");
    expect(total()).toHaveTextContent("TZS 15,500");
    await user.click(screen.getByRole("button", { name: "Remove Safari (Bottle)" }));
    expect(total()).toHaveTextContent("TZS 13,500");
    expect(salePosts).toHaveLength(0); // nothing is saved until payment is taken
  });

  it("refuses to add more than is in stock, counting what is already in the sale", async () => {
    const user = userEvent.setup();
    render(<DailySheetPage />);
    await add(user, "Safari", "4");
    await add(user, "Safari", "2");
    expect(screen.getByRole("alert")).toHaveTextContent("Only 5 left in stock, and 4 already in this sale.");
    expect(total()).toHaveTextContent("TZS 8,000");
  });

  it("sells a line as a package at the package's own price, checking stock in bottles", async () => {
    const user = userEvent.setup();
    render(<DailySheetPage />);
    await add(user, "Konyagi", "2");
    await user.selectOptions(await screen.findByLabelText("Konyagi (Bottle) sold as"), "9");
    expect(total()).toHaveTextContent("TZS 100,000"); // 2 crates x 50,000
    expect(screen.getByRole("button", { name: "One more Konyagi (Crate)" })).toBeDisabled(); // 36 bottles, only 30 left
  });

  it("saves everything as one sale, then starts an empty one", async () => {
    const user = userEvent.setup();
    render(<DailySheetPage />);
    await add(user, "Konyagi", "2");
    await add(user, "Safari", "3");
    await payAndSave(user);
    await screen.findByRole("dialog", { name: "Sale saved" });
    expect(salePosts).toHaveLength(1);
    expect(salePosts[0].items).toEqual([{ product: 7, quantity: 2 }, { product: 8, quantity: 3 }]);
    expect(screen.queryByRole("region", { name: "Current sale" })).not.toBeInTheDocument();
    expect(screen.getByText(/Saved: 2 Bottle × Konyagi, 3 Bottle × Safari, TZS 15,000/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to the sheet" }));
    await add(user, "Safari", "1");
    await payAndSave(user);
    await waitFor(() => expect(salePosts).toHaveLength(2));
    expect(salePosts[0].request_key).toBeTruthy();
    expect(salePosts[1].request_key).not.toBe(salePosts[0].request_key);
  });

  it("keeps the sale and its key through a reload after a save with no answer", async () => {
    const user = userEvent.setup();
    saleResponder = () => Promise.reject(new TypeError("Failed to fetch"));
    const first = render(<DailySheetPage />);
    await add(user, "Konyagi", "2");
    await payAndSave(user);
    await waitFor(() => expect(salePosts).toHaveLength(1));
    first.unmount();

    saleResponder = () => json(sale, 201);
    render(<DailySheetPage />);
    expect(await screen.findByText(/The last try to save this sale got no answer/)).toBeInTheDocument();
    expect(total()).toHaveTextContent("TZS 9,000");
    await payAndSave(user);
    await waitFor(() => expect(salePosts).toHaveLength(2));
    expect(salePosts[1].request_key).toBe(salePosts[0].request_key);
  });

  it("asks before clearing the whole sale", async () => {
    const user = userEvent.setup();
    render(<DailySheetPage />);
    await add(user, "Konyagi", "2");
    await user.click(screen.getByRole("button", { name: "Clear sale" }));
    expect(total()).toHaveTextContent("TZS 9,000");
    await user.click(screen.getByRole("button", { name: "Yes, clear it" }));
    expect(screen.queryByRole("region", { name: "Current sale" })).not.toBeInTheDocument();
  });
});

describe("selling from a phone", () => {
  beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })));

  it("shows a list of products, each with its quantity box and Add button, not the wide sheet", async () => {
    render(<DailySheetPage />);
    const products = within(await screen.findByRole("list", { name: "Products" })).getAllByRole("listitem");
    expect(products).toHaveLength(2);
    expect(products[0]).toHaveTextContent("Konyagi");
    expect(products[0]).toHaveTextContent("TZS 4,500 per Bottle");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(within(products[1]).getByRole("button", { name: "Add Safari to the sale" })).toBeInTheDocument();
  });

  it("adds to the same current sale, and the full sheet is one tap away", async () => {
    const user = userEvent.setup();
    render(<DailySheetPage />);
    await add(user, "Konyagi", "2");
    expect(total()).toHaveTextContent("TZS 9,000");
    expect(screen.getByText("2 in this sale")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show the full sheet" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show the product list" }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("keeps the sale to a compact bar so the products stay in view, and opens the items on request", async () => {
    const user = userEvent.setup();
    render(<DailySheetPage />);
    await add(user, "Konyagi", "2");
    await add(user, "Safari", "1");
    expect(total()).toHaveTextContent("TZS 11,000");
    expect(screen.queryByLabelText("Quantity of Konyagi (Bottle) in this sale")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show items" }));
    await user.click(screen.getByRole("button", { name: "One more Konyagi (Bottle)" }));
    expect(total()).toHaveTextContent("TZS 15,500");
    await user.click(screen.getByRole("button", { name: "Hide items" }));
    expect(screen.queryByLabelText("Quantity of Konyagi (Bottle) in this sale")).not.toBeInTheDocument();
    expect(takePayment()).toBeEnabled();
  });

  it("refuses more than is in stock, beside the product", async () => {
    const user = userEvent.setup();
    render(<DailySheetPage />);
    await add(user, "Safari", "6");
    expect(screen.getByRole("alert")).toHaveTextContent("Only 5 left in stock.");
    expect(screen.queryByRole("region", { name: "Current sale" })).not.toBeInTheDocument();
  });
});
