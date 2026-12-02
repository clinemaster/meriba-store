/**
 * The sale being put together at the till: what is in it, what each line costs, and whether it can be paid for.
 * Only the product, the package and the quantity are kept. Prices and stock are always read from the latest figures,
 * and the server works out the price again when the sale is saved.
 */
import { formatQty, toCents, type CartLine } from "./money";
import type { Product } from "./types";

export type Pack = Product["units"][number];

/** `unitId` is null for the product's own unit (a bottle). `quantity` is text so the box can be empty while typing. */
export type CartEntry = { productId: number; unitId: number | null; name: string; quantity: string };

/** What the cart needs to know about a product, as today's Daily Sheet shows it. */
export type CartStockLine = { product: number | null; details: string; unit: string; sales_price: string | null; closing_stock: string | null };

export type CartRow = CartLine & {
  key: string; baseUnit: string; basePrice: string; packs: Pack[];
  /** What stops this line being sold, in plain words, or null. */
  problem: string | null;
  /** There is stock for one more of this line. */
  canAddOne: boolean;
};

export const entryKey = (entry: Pick<CartEntry, "productId" | "unitId">) => `${entry.productId}:${entry.unitId ?? ""}`;

const count = (entry: CartEntry) => Number(entry.quantity) || 0;

/** Adding a product that is already in the sale (in the same unit) raises its quantity instead of adding a line. */
export function addEntry(entries: CartEntry[], added: CartEntry): CartEntry[] {
  const key = entryKey(added);
  if (!entries.some((e) => entryKey(e) === key)) return [...entries, added];
  return entries.map((e) => (entryKey(e) === key ? { ...e, quantity: String(count(e) + count(added)) } : e));
}

export function setQuantity(entries: CartEntry[], key: string, quantity: string): CartEntry[] {
  return entries.map((e) => (entryKey(e) === key ? { ...e, quantity } : e));
}

export function removeEntry(entries: CartEntry[], key: string): CartEntry[] {
  return entries.filter((e) => entryKey(e) !== key);
}

/** Sell a line in another unit. If the sale already has the product in that unit, the two lines become one. */
export function setUnit(entries: CartEntry[], key: string, unitId: number | null): CartEntry[] {
  const entry = entries.find((e) => entryKey(e) === key);
  if (!entry || entry.unitId === unitId) return entries;
  const moved = { ...entry, unitId };
  if (entries.some((e) => entryKey(e) === entryKey(moved))) return addEntry(removeEntry(entries, key), moved);
  return entries.map((e) => (e === entry ? moved : e));
}

/** `packs` holds each product's sellable packages; a product missing from it has not been looked up yet. */
export function priceCart(entries: CartEntry[], sheet: CartStockLine[], packs: Record<number, Pack[] | undefined>): CartRow[] {
  const rows = entries.map((entry) => {
    const line = sheet.find((l) => l.product === entry.productId);
    const known = packs[entry.productId];
    const pack = entry.unitId === null ? null : known?.find((u) => u.id === entry.unitId) ?? null;
    const priced = !!line && (entry.unitId === null || !!pack);
    return {
      entry, line, known,
      row: {
        key: entryKey(entry), productId: entry.productId, unitId: entry.unitId, name: line?.details ?? entry.name,
        unit: pack?.name ?? (entry.unitId === null ? line?.unit ?? "" : ""),
        factor: pack ? Number(pack.factor) : 1,
        priceCents: priced ? toCents(pack ? pack.selling_price : line.sales_price) : 0,
        quantity: count(entry), stock: Number(line?.closing_stock ?? 0),
        baseUnit: line?.unit ?? "", basePrice: line?.sales_price ?? "0", packs: known ?? [],
      },
    };
  });

  // Bottles and crates of one product come out of the same stock, so they are added up together.
  const needed = new Map<number, number>();
  for (const { row } of rows) needed.set(row.productId, (needed.get(row.productId) ?? 0) + row.quantity * row.factor);

  return rows.map(({ entry, line, known, row }) => {
    const taken = needed.get(row.productId) ?? 0;
    let problem: string | null = null;
    if (!line) problem = `${row.name} is no longer on sale. Remove it.`;
    else if (entry.unitId !== null && !known) problem = `Checking the price of ${row.name}…`;
    else if (entry.unitId !== null && !row.unit) problem = `${row.name} is no longer sold in that package. Choose another or remove it.`;
    else if (row.priceCents <= 0) problem = `${row.name} has no selling price. Ask the Owner to set one.`;
    else if (row.quantity < 1) problem = `Enter a quantity for ${row.name}, or remove it.`;
    else if (taken > row.stock) problem = `Only ${formatQty(row.stock)} of ${row.name} left in stock.`;
    return { ...row, problem, canAddOne: !!line && taken + row.factor <= row.stock };
  });
}
