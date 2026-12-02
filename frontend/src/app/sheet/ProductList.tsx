"use client";

import { StockBadge } from "@/components/ui";
import { formatQty, formatTZS } from "@/lib/money";
import type { StockStatus } from "@/lib/types";

export type ListLine = {
  number: number; product: number | null; details: string; unit: string; sales_price: string | null;
  closing_stock: string | null; stock_status?: StockStatus;
};

/**
 * Selling from a phone: the Daily Sheet's lines as a list of products, each with what the cashier needs and nothing
 * else (name, price, stock) and a quantity box with its Add button right beside it, never off the edge of the screen.
 * The full sheet is one tap away.
 */
export function ProductList({ lines, typed, onType, onAdd, inSale, refused }: {
  lines: ListLine[]; typed: Record<number, string>; onType: (number: number, value: string) => void; onAdd: (line: ListLine) => void;
  inSale: (product: number | null) => number; refused: { number: number; message: string } | null;
}) {
  return (
    <ul aria-label="Products" className="grid gap-3 sm:grid-cols-2">
      {lines.map((l) => {
        const left = Number(l.closing_stock ?? 0);
        const count = l.product ? inSale(l.product) : 0;
        return (
          <li key={`${l.number}-${l.details}`} className="card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-lg font-semibold">{l.details}</p>
                <p className="text-ink-muted">{formatTZS(l.sales_price ?? "0")} per {l.unit}</p>
              </div>
              <div className="shrink-0 text-right">
                {l.stock_status ? <StockBadge status={l.stock_status} quantity={l.closing_stock ?? "0"} /> : <span className="tabular-nums">{formatQty(left)} left</span>}
              </div>
            </div>
            {l.product && left > 0 ? (
              <div className="mt-3">
                <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); onAdd(l); }}>
                  <input aria-label={`Quantity of ${l.details} sold`} className="input w-24 text-center text-lg" inputMode="numeric" placeholder="0"
                    value={typed[l.number] ?? ""} onChange={(e) => onType(l.number, e.target.value.replace(/\D/g, ""))} />
                  <button className="btn-primary flex-1" disabled={!Number(typed[l.number])} aria-label={`Add ${l.details} to the sale`}>Add to sale</button>
                </form>
                {count > 0 && <p className="mt-1 font-semibold text-brand-700">{formatQty(count)} in this sale</p>}
                {refused?.number === l.number && <p role="alert" className="mt-1 font-semibold text-red-800">⚠ {refused.message}</p>}
              </div>
            ) : <p className="mt-3 font-semibold text-slate-600">{l.product ? "Out of stock" : ""}</p>}
          </li>
        );
      })}
    </ul>
  );
}
