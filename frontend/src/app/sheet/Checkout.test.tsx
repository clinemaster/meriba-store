import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { priceCart, type CartEntry } from "@/lib/cart";
import type { Sale } from "@/lib/types";

import { Checkout } from "./Checkout";

const sheet = [
  { product: 7, details: "Konyagi ndogo 200ml", unit: "Bottle", sales_price: "4500", closing_stock: "30" },
  { product: 8, details: "Safari Kubwa", unit: "Bottle", sales_price: "2000", closing_stock: "10" },
];
const packs = { 7: [{ id: 9, name: "Crate", factor: "12.000", selling_price: "50000.00", is_verified: true, is_active: true }] };
const konyagi = (quantity: number, unitId: number | null = null): CartEntry => ({ productId: 7, unitId, name: "Konyagi ndogo 200ml", quantity: String(quantity) });
const safari = (quantity: number): CartEntry => ({ productId: 8, unitId: null, name: "Safari Kubwa", quantity: String(quantity) });
const savedSale = {
  id: 1, receipt_number: "MB-20261102-0001", status: "COMPLETED", status_label: "Completed", business_date: "2026-11-02",
  created_at: "2026-11-02T09:00:00Z", cashier_name: "Asha", subtotal: "9000.00", total: "9000.00", amount_tendered: "10000.00", change_due: "1000.00",
  items: [{ id: 1, product: 7, product_name: "Konyagi ndogo 200ml", unit_name: "Bottle", quantity: "2.000", unit_price: "4500.00", line_total: "9000.00" }],
  payments: [{ id: 1, method_name: "Cash", is_cash: true, amount: "9000.00", tendered: "10000.00", reference: "", status: "RECORDED" }],
  void_reason: "", voided_by_name: "",
};

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
const provider = (id: number, category: number, name: string) => ({ id, category, category_name: "", code: name.toLowerCase(), name, description: "", is_active: true, sort_order: id, created_at: "", updated_at: "", in_use: false });
// As the server sends them to a cashier: only what is switched on.
const methods = [
  { id: 1, code: "cash", name: "Cash", icon: "cash", is_cash: true, requires_provider: false, reference_label: "", is_active: true, providers: [] },
  { id: 2, code: "mobile-money", name: "Mobile Money", icon: "phone", is_cash: false, requires_provider: true, reference_label: "Transaction ID", is_active: true,
    providers: [provider(21, 2, "M-PESA"), provider(22, 2, "Mixx by Yas"), provider(23, 2, "Airtel Money")] },
  { id: 3, code: "bank", name: "Bank", icon: "bank", is_cash: false, requires_provider: true, reference_label: "Bank reference", is_active: true,
    providers: [provider(31, 3, "NMB"), provider(32, 3, "CRDB")] },
];
let salePosts: { request_key: string; items: unknown[]; payments: unknown[] }[];
let saleResponder: () => Promise<Response>;
let onSaved: ReturnType<typeof vi.fn<(sale: Sale) => void>>;
let onClose: ReturnType<typeof vi.fn<() => void>>;
let onUnconfirmed: ReturnType<typeof vi.fn<(value: boolean) => void>>;
let onRefused: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  document.cookie = "csrftoken=test-token";
  salePosts = [];
  saleResponder = () => json(savedSale, 201);
  onSaved = vi.fn<(sale: Sale) => void>();
  onClose = vi.fn<() => void>();
  onUnconfirmed = vi.fn<(value: boolean) => void>();
  onRefused = vi.fn<() => void>();
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url.includes("/sales/") && init?.method === "POST") {
      salePosts.push(JSON.parse(String(init.body)));
      return saleResponder();
    }
    if (url.includes("/payment-methods/")) return json(methods);
    if (url.includes("/settings/")) return json({ branch_name: "MERIBA Main Branch", receipt_header: "MERIBA STORE", receipt_footer: "", split_payments_enabled: true });
    return json({ message: "not mocked" }, 404);
  }));
});

async function open(entries: CartEntry[] = [konyagi(2)], unconfirmed = false) {
  render(<Checkout rows={priceCart(entries, sheet, packs)} requestKey="key-1" unconfirmed={unconfirmed} onUnconfirmed={onUnconfirmed}
    onClose={onClose} onSaved={onSaved} onRefused={onRefused} />);
  await screen.findByRole("radio", { name: /Cash/ });
}
const saveButton = () => screen.getByRole("button", { name: /^Save sale/ });

describe("taking payment for the current sale", () => {
  it("lists every product with its amount and adds them into one total", async () => {
    await open([konyagi(2), safari(3)]);
    const items = within(screen.getByRole("list", { name: "Products in this sale" })).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("2 Bottle × TZS 4,500");
    expect(items[0]).toHaveTextContent("TZS 9,000");
    expect(items[1]).toHaveTextContent("TZS 6,000");
    expect(screen.getByTestId("sale-total")).toHaveTextContent("TZS 15,000");
  });

  it("sends all the products, bottles and packages, as one sale", async () => {
    const user = userEvent.setup();
    await open([konyagi(2), konyagi(1, 9), safari(3)]);
    expect(screen.getByTestId("sale-total")).toHaveTextContent("TZS 65,000");
    await user.click(saveButton());
    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(salePosts[0].items).toEqual([{ product: 7, quantity: 2 }, { product: 7, quantity: 1, unit: 9 }, { product: 8, quantity: 3 }]);
    expect(salePosts[0].payments).toEqual([{ method: 1, amount: "65000.00", reference: "" }]);
  });

  it("shows change for cash and blocks saving when the amount is too small", async () => {
    const user = userEvent.setup();
    await open();
    const received = screen.getByLabelText("Cash received (TZS)");
    await user.type(received, "5000");
    expect(screen.getByText(/Still to pay: TZS 4,000/)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    await user.clear(received);
    await user.type(received, "10000");
    expect(screen.getByText("Change to give back")).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  it("will not save more than is left in stock and says so in plain words", async () => {
    await open([konyagi(31)]);
    expect(screen.getByRole("alert")).toHaveTextContent("Only 30 of Konyagi ndogo 200ml left in stock.");
    expect(saveButton()).toBeDisabled();
  });

  it("lets a sale with no answer be retried even when its own stock deduction makes the stock look short", async () => {
    const user = userEvent.setup();
    await open([konyagi(31)], true);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(saveButton());
    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(salePosts[0].request_key).toBe("key-1");
  });

  it("a double click saves the sale only once (AT-UX-06), then shows the receipt", async () => {
    const user = userEvent.setup();
    let release: (r: Response) => void = () => {};
    saleResponder = () => new Promise<Response>((resolve) => { release = resolve; });
    await open();
    await user.dblClick(saveButton());
    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(screen.getByRole("button", { name: /Saving the sale/ })).toBeDisabled();
    release(new Response(JSON.stringify(savedSale), { status: 201 }));
    expect(await screen.findByText(/has been saved and added to the sheet/)).toBeInTheDocument();
    expect(screen.getAllByText(/MB-20261102-0001/).length).toBeGreaterThan(0);
    expect(screen.getByText("Give change: TZS 1,000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print Receipt" })).toBeInTheDocument();
    expect(salePosts).toHaveLength(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("cannot be closed while the sale is being saved", async () => {
    const user = userEvent.setup();
    saleResponder = () => new Promise<Response>(() => {});
    await open();
    await user.click(saveButton());
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Back to the sale" })).toBeDisabled();
  });

  it("keeps what was typed after a connection problem and retries with the same key (AT-UX-04)", async () => {
    const user = userEvent.setup();
    saleResponder = () => Promise.reject(new TypeError("Failed to fetch"));
    await open();
    await user.click(saveButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not reach the shop system. Check the connection and try again.");
    expect(screen.getByTestId("sale-total")).toHaveTextContent("TZS 9,000"); // nothing was lost
    expect(onSaved).not.toHaveBeenCalled();

    saleResponder = () => json(savedSale, 201);
    await user.click(saveButton());
    await screen.findByText(/has been saved/);
    expect(salePosts).toHaveLength(2);
    expect(salePosts[1].request_key).toBe(salePosts[0].request_key); // the server will treat it as the same sale
    expect(salePosts[1].items).toEqual([{ product: 7, quantity: 2 }]);
    expect(salePosts[1].payments).toEqual([{ method: 1, amount: "9000.00", reference: "" }]);
    expect(onUnconfirmed.mock.calls).toEqual([[true], [true]]); // never marked as safely not saved
  });

  it("knows nothing was saved when the server refuses the sale, and asks for fresh figures", async () => {
    const user = userEvent.setup();
    saleResponder = () => json({ code: "insufficient_stock", message: "Not enough stock of Konyagi ndogo 200ml. Only 1 left." }, 409);
    await open();
    await user.click(saveButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Only 1 left.");
    expect(onUnconfirmed.mock.calls).toEqual([[true], [false]]);
    expect(onRefused).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("warns when an earlier try had saved the sale without a later change", async () => {
    const user = userEvent.setup();
    saleResponder = () => json({ ...savedSale, already_saved: true }, 200);
    await open([konyagi(2), safari(1)], true);
    await user.click(saveButton());
    expect(await screen.findByText(/An earlier try had already saved this sale/)).toBeInTheDocument();
  });

  it("does not warn when the earlier try saved exactly what is on the screen", async () => {
    const user = userEvent.setup();
    saleResponder = () => json({ ...savedSale, already_saved: true }, 200);
    await open([konyagi(2)], true);
    await user.click(saveButton());
    await screen.findByText(/has been saved/);
    expect(screen.queryByText(/An earlier try/)).not.toBeInTheDocument();
  });

  it("records cash without asking for a provider", async () => {
    const user = userEvent.setup();
    await open();
    expect(screen.queryByText(/Which/)).not.toBeInTheDocument();
    await user.click(saveButton());
    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(salePosts[0].payments).toEqual([{ method: 1, amount: "9000.00", reference: "" }]);
  });

  it("asks which mobile money provider was used and will not save without one", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("radio", { name: /Mobile Money/ }));
    expect(screen.getByRole("radio", { name: "M-PESA" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Airtel Money" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "NMB" })).not.toBeInTheDocument();
    expect(screen.getByText(/Choose the Mobile Money provider/)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "Mixx by Yas" }));
    await user.type(screen.getByLabelText("Transaction ID (optional)"), "QX7781");
    await user.click(saveButton());
    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(salePosts[0].payments).toEqual([{ method: 2, provider: 22, amount: "9000.00", reference: "QX7781" }]);
  });

  it("shows the banks for Bank and forgets the provider when the category changes", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("radio", { name: /Bank/ }));
    await user.click(screen.getByRole("radio", { name: "CRDB" }));
    await user.click(screen.getByRole("radio", { name: /Mobile Money/ }));
    expect(saveButton()).toBeDisabled();
    expect(screen.queryByRole("radio", { name: "CRDB" })).not.toBeInTheDocument();
  });

  it("splits one sale over cash, M-PESA and a bank", async () => {
    const user = userEvent.setup();
    await open([konyagi(4)]); // 18,000
    await user.click(screen.getByRole("button", { name: "Customer is paying with more than one method" }));
    await user.type(screen.getByLabelText("Cash received (TZS)"), "8000");
    const second = screen.getByRole("radiogroup", { name: "Payment 2 method" });
    await user.click(within(second).getByRole("radio", { name: /Mobile Money/ }));
    await user.click(screen.getByRole("radio", { name: "M-PESA" }));
    await user.type(screen.getByLabelText("Mobile Money · M-PESA amount (TZS)"), "6000");
    expect(screen.getByText(/Still to pay: TZS 4,000/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "+ Add another payment" }));
    await user.click(within(screen.getByRole("radiogroup", { name: "Payment 3 method" })).getByRole("radio", { name: /Bank/ }));
    await user.click(screen.getByRole("radio", { name: "NMB" }));
    await user.type(screen.getByLabelText("Bank · NMB amount (TZS)"), "4000");
    await user.click(saveButton());
    await waitFor(() => expect(salePosts).toHaveLength(1));
    expect(salePosts[0].payments).toEqual([
      { method: 1, amount: "8000.00", reference: "" },
      { method: 2, provider: 21, amount: "6000.00", reference: "" },
      { method: 3, provider: 31, amount: "4000.00", reference: "" },
    ]);
  });

  it("refuses the same provider twice in one sale", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("button", { name: "Customer is paying with more than one method" }));
    await user.click(within(screen.getByRole("radiogroup", { name: "Payment 1 method" })).getByRole("radio", { name: /Mobile Money/ }));
    await user.click(within(screen.getAllByTestId("payment-line")[0]).getByRole("radio", { name: "M-PESA" }));
    await user.click(within(screen.getByRole("radiogroup", { name: "Payment 2 method" })).getByRole("radio", { name: /Mobile Money/ }));
    await user.click(within(screen.getAllByTestId("payment-line")[1]).getByRole("radio", { name: "M-PESA" }));
    expect(screen.getByText(/appears twice/)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });
});
