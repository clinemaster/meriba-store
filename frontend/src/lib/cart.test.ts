import { describe, expect, it } from "vitest";

import { addEntry, priceCart, removeEntry, setQuantity, setUnit, type CartEntry } from "./cart";
import { cartTotalCents } from "./money";

const sheet = [
  { product: 1, details: "Konyagi", unit: "Bottle", sales_price: "4500", closing_stock: "30" },
  { product: 2, details: "Safari", unit: "Bottle", sales_price: "2000", closing_stock: "5" },
];
const crate = { id: 9, name: "Crate", factor: "12.000", selling_price: "50000.00", is_verified: true, is_active: true };
const packs = { 1: [crate], 2: [] };
const entry = (productId: number, quantity: number, unitId: number | null = null): CartEntry => ({ productId, unitId, name: `p${productId}`, quantity: String(quantity) });

describe("the current sale", () => {
  it("adds the same product to its line, and a package as a line of its own", () => {
    let cart = addEntry([], entry(1, 2));
    cart = addEntry(cart, entry(2, 1));
    cart = addEntry(cart, entry(1, 3));
    cart = addEntry(cart, entry(1, 1, 9));
    expect(cart.map((e) => [e.productId, e.unitId, e.quantity])).toEqual([[1, null, "5"], [2, null, "1"], [1, 9, "1"]]);
  });

  it("changes and removes one line only", () => {
    const cart = [entry(1, 2), entry(2, 1)];
    expect(setQuantity(cart, "1:", "7").map((e) => e.quantity)).toEqual(["7", "1"]);
    expect(removeEntry(cart, "1:")).toEqual([entry(2, 1)]);
  });

  it("changes a line's unit, joining it to a line already in that unit", () => {
    expect(setUnit([entry(1, 2)], "1:", 9)).toEqual([entry(1, 2, 9)]);
    expect(setUnit([entry(1, 2), entry(1, 1, 9)], "1:", 9)).toEqual([entry(1, 3, 9)]);
  });

  it("prices every line from the latest figures and totals them", () => {
    const rows = priceCart([entry(1, 2), entry(1, 1, 9), entry(2, 3)], sheet, packs);
    expect(rows.map((r) => [r.unit, r.priceCents, r.quantity])).toEqual([["Bottle", 450000, 2], ["Crate", 5000000, 1], ["Bottle", 200000, 3]]);
    expect(cartTotalCents(rows)).toBe(6500000);
    expect(rows.every((r) => r.problem === null)).toBe(true);
  });

  it("checks bottles and crates of one product against the same stock", () => {
    const rows = priceCart([entry(1, 7), entry(1, 2, 9), entry(2, 5)], sheet, packs); // 7 + 24 = 31 of 30
    expect(rows[0].problem).toBe("Only 30 of Konyagi left in stock.");
    expect(rows[1].problem).toBe("Only 30 of Konyagi left in stock.");
    expect(rows[2].problem).toBeNull();
    expect(rows.map((r) => r.canAddOne)).toEqual([false, false, false]);
  });

  it("says what is wrong with a line that cannot be sold", () => {
    const problem = (e: CartEntry, known: Parameters<typeof priceCart>[2] = packs) => priceCart([e], sheet, known)[0].problem;
    expect(problem(entry(3, 1))).toBe("p3 is no longer on sale. Remove it.");
    expect(problem(entry(1, 1, 9), {})).toBe("Checking the price of Konyagi…");
    expect(problem(entry(1, 1, 8))).toBe("Konyagi is no longer sold in that package. Choose another or remove it.");
    expect(problem(entry(1, 0))).toBe("Enter a quantity for Konyagi, or remove it.");
  });
});
