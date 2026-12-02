"use client";

import { useState } from "react";

import { Alert, useConfirm } from "@/components/ui";
import { removeEntry, setQuantity, setUnit, type CartEntry, type CartRow } from "@/lib/cart";
import { cartTotalCents, formatQty, formatTZS, lineTotalCents } from "@/lib/money";
import { useIsDesktop } from "@/lib/useIsDesktop";

/**
 * The current sale, kept in view at the bottom of the screen while products are added from the sheet.
 * Quantities and packages are changed here; payment is taken once, for everything.
 * On a phone it is a compact bar (lines, total, Take payment) so the product list stays in view; the items open on request.
 */
export function SaleCart({ rows, unconfirmed, disabled = false, onChange, onClear, onCheckout }: {
  rows: CartRow[]; unconfirmed: boolean; disabled?: boolean;
  onChange: (edit: (entries: CartEntry[]) => CartEntry[]) => void;
  onClear: () => void; onCheckout: () => void;
}) {
  const { confirm, confirmation, asking } = useConfirm();
  const desktop = useIsDesktop();
  const [open, setOpen] = useState(false);
  const showLines = desktop || open;
  const total = cartTotalCents(rows);
  const problems = Array.from(new Set(rows.map((r) => r.problem).filter((p): p is string => !!p)));
  // After a save with no answer the server may already hold this sale, with its stock taken off. Retrying must stay
  // possible even if the stock now looks short: the server returns the saved sale rather than making another.
  const ready = rows.every((r) => r.quantity >= 1) && (unconfirmed || problems.length === 0);
  const mayBeSaved = "A save was tried and no answer came back, so this sale may already be saved. Check Today's Sales before selling these again.";

  function remove(row: CartRow) {
    const run = () => onChange((entries) => removeEntry(entries, row.key));
    if (unconfirmed && rows.length === 1) confirm({ message: `${mayBeSaved} Remove it anyway?`, yes: "Yes, remove it", run });
    else run();
  }

  return (
    <section aria-label="Current sale" className="card no-print sticky bottom-0 z-10 space-y-2 border-2 border-brand-600 shadow-2xl">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Current sale · {rows.length} {rows.length === 1 ? "line" : "lines"}</h2>
        {!desktop && (
          <button type="button" className="btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? "Hide items" : "Show items"}</button>
        )}
      </div>

      {/* Rows that wrap, not a table: on a phone every control stays on the screen. */}
      {showLines && <ul className="max-h-[45vh] divide-y divide-slate-200 overflow-y-auto lg:max-h-[30vh]">
        {rows.map((r) => {
          const label = r.unit ? `${r.name} (${r.unit})` : r.name;
          return (
            <li key={r.key} className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 px-1 py-2">
              <div className="min-w-[10rem] flex-1">
                <span className="block font-semibold">{r.name}</span>
                <span className="block text-sm text-slate-600">{formatTZS(r.priceCents, true)}{r.unit ? ` per ${r.unit}` : ""}</span>
              </div>
              {(r.packs.length > 0 || r.unitId != null) && (
                <select aria-label={`${label} sold as`} className="input min-h-[2.5rem] w-auto max-w-full" value={r.unitId ?? ""}
                  onChange={(e) => onChange((entries) => setUnit(entries, r.key, e.target.value ? Number(e.target.value) : null))}>
                  <option value="">{r.baseUnit} · {formatTZS(r.basePrice)}</option>
                  {r.packs.map((u) => <option key={u.id} value={u.id}>{u.name} of {formatQty(u.factor)} · {formatTZS(u.selling_price)}</option>)}
                  {r.unitId != null && !r.packs.some((u) => u.id === r.unitId) && <option value={r.unitId}>Package not available</option>}
                </select>
              )}
              <div className="flex items-center gap-1">
                <button type="button" className="btn-icon" aria-label={`One less ${label}`} disabled={r.quantity <= 1}
                  onClick={() => onChange((entries) => setQuantity(entries, r.key, String(r.quantity - 1)))}>−</button>
                <input aria-label={`Quantity of ${label} in this sale`} className="input min-h-[2.5rem] w-16 text-center" inputMode="numeric"
                  value={r.quantity === 0 ? "" : r.quantity} onFocus={(e) => e.target.select()}
                  onChange={(e) => onChange((entries) => setQuantity(entries, r.key, e.target.value.replace(/\D/g, "")))} />
                <button type="button" className="btn-icon" aria-label={`One more ${label}`} disabled={!r.canAddOne}
                  onClick={() => onChange((entries) => setQuantity(entries, r.key, String(r.quantity + 1)))}>+</button>
              </div>
              <span className="min-w-[6.5rem] text-right font-semibold tabular-nums">{formatTZS(lineTotalCents(r), true)}</span>
              <button type="button" className="btn-sm btn-delete" aria-label={`Remove ${label}`} onClick={() => remove(r)}>Remove</button>
            </li>
          );
        })}
      </ul>}

      {unconfirmed && <Alert kind="warning">The last try to save this sale got no answer. Press Take payment to try again; it will be saved only once.</Alert>}
      {problems.length > 0 && <Alert kind="error">{problems.map((p) => <span key={p} className="block">{p}</span>)}</Alert>}

      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-lg font-semibold">Total <span className="ml-2 text-2xl font-bold tabular-nums" data-testid="cart-total">{formatTZS(total, true)}</span></p>
        {showLines && <button type="button" className="btn-secondary" disabled={asking} onClick={() => confirm({
          message: unconfirmed ? `${mayBeSaved} Clear it anyway?` : "Remove every product from this sale?", yes: "Yes, clear it", run: onClear,
        })}>Clear sale</button>}
        <button type="button" className="btn-primary flex-1 sm:flex-none" disabled={!ready || disabled} onClick={onCheckout}>{disabled ? "Refreshing…" : "Take payment"} · {formatTZS(total, true)}</button>
      </div>
      {confirmation}
    </section>
  );
}
