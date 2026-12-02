"use client";

import { useEffect, useMemo, useState } from "react";

import { PaymentLines } from "@/components/PaymentLines";
import { Receipt } from "@/components/Receipt";
import { ShareReceipt } from "@/components/ShareReceipt";
import { Alert, Modal, Spinner } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import type { CartRow } from "@/lib/cart";
import { cartTotalCents, centsToApi, formatQty, formatTZS, lineTotalCents, settle, toCents } from "@/lib/money";
import { allocationProblem, duplicateAllocation, newAllocation, usableCategories, type Allocation } from "@/lib/payments";
import type { PaymentMethod, Sale, ShopSettings } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";

/** One line as "product, unit, quantity", to tell whether a saved sale holds what is on the screen. */
const fingerprint = (lines: string[]) => lines.sort().join("|");

/**
 * The current sale becomes one transaction: one receipt, how it was paid, stock taken off.
 * Everything the till needs to take the money is here: change for cash, more than one payment method,
 * and the receipt to print.
 */
export function Checkout({ rows, requestKey, unconfirmed, onUnconfirmed, onClose, onSaved, onRefused }: {
  rows: CartRow[]; requestKey: string; unconfirmed: boolean; onUnconfirmed: (value: boolean) => void;
  onClose: () => void; onSaved: (sale: Sale) => void; onRefused?: () => void;
}) {
  const methods = useLoad<PaymentMethod[]>("/payment-methods/");
  const shop = useLoad<ShopSettings>("/settings/");

  const [split, setSplit] = useState(false);
  const [lines, setLines] = useState<Allocation[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<{ sale: Sale; differs: boolean } | null>(null);

  const active = useMemo(() => usableCategories(methods.data), [methods.data]);
  useEffect(() => {
    if (lines.length === 0 && active.length) setLines([newAllocation((active.find((m) => m.is_cash) ?? active[0]).id)]);
  }, [active, lines.length]);

  const totalCents = cartTotalCents(rows);
  // After a save with no answer, the stock may already be taken off by this very sale, so it does not block a retry.
  const cartProblem = unconfirmed ? null : rows.find((r) => r.problem)?.problem ?? null;

  const tenders = lines.map((line) => {
    const method = active.find((m) => m.id === line.methodId);
    // Paying by one method: an empty box means "the exact total".
    const cents = !split && line.amount === "" ? totalCents : toCents(line.amount);
    return { line, methodId: line.methodId ?? 0, isCash: !!method?.is_cash, cents };
  });
  const settlement = settle(totalCents, tenders);
  const lineProblem = lines.map((l) => allocationProblem(l, active)).find((p) => p !== null)
    ?? (duplicateAllocation(lines) ? "The same payment method and provider appears twice. Put the whole amount on one line." : null);
  // Both are shown: what is still owed, and what a payment line is missing.
  const paymentProblems = [settlement.ok ? null : settlement.problem, lineProblem].filter((p): p is string => !!p);
  const paymentProblem = paymentProblems[0] ?? null;
  const ready = rows.length > 0 && rows.every((r) => r.quantity >= 1) && !cartProblem && paymentProblem === null && !busy;

  async function save() {
    if (!ready) return;
    setBusy(true);
    setProblem(null);
    const sent = fingerprint(rows.map((r) => `${r.productId}:${r.unit}:${r.quantity}`));
    // Marked before sending: if the page is reloaded while waiting, the sale is still treated as possibly saved.
    onUnconfirmed(true);
    try {
      const sale = await api<Sale>("/sales/", {
        method: "POST",
        body: {
          request_key: requestKey,
          items: rows.map((r) => ({ product: r.productId, quantity: r.quantity, ...(r.unitId ? { unit: r.unitId } : {}) })),
          payments: tenders.filter((t) => t.cents > 0).map((t) => ({
            method: t.methodId, amount: centsToApi(t.cents), reference: t.line.reference,
            ...(t.line.providerId ? { provider: t.line.providerId } : {}),
          })),
        },
      });
      const kept = fingerprint(sale.items.map((i) => `${i.product}:${i.unit_name}:${Number(i.quantity)}`));
      setDone({ sale, differs: !!sale.already_saved && kept !== sent });
      onSaved(sale);
    } catch (err) {
      // The server refused the sale itself, so nothing was saved. Any other failure leaves that unknown.
      if (err instanceof ApiError && (err.status === 400 || err.status === 409)) {
        onUnconfirmed(false);
        onRefused?.();
      }
      // The sale and everything typed are kept as they were, so nothing has to be entered again.
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const { sale, differs } = done;
    return (
      <Modal title="Sale saved" onClose={onClose}>
        <div className="no-print mb-4 space-y-2">
          <Alert kind="success">Receipt <span className="font-bold">{sale.receipt_number}</span> for {formatTZS(sale.total)} has been saved and added to the sheet.</Alert>
          {differs && (
            <Alert kind="warning">An earlier try had already saved this sale. What was changed after that try is <strong>not</strong> on this receipt. Check it against the customer&apos;s goods, and enter anything missing as a new sale.</Alert>
          )}
          {Number(sale.change_due) > 0 && <p className="text-xl font-bold">Give change: {formatTZS(sale.change_due)}</p>}
        </div>
        <Receipt sale={sale} shop={shop.data} />
        <div className="no-print mt-4 flex flex-wrap gap-3">
          <button className="btn-cancel" autoFocus onClick={onClose}>Back to the sheet</button>
          <button className="btn-primary" onClick={() => window.print()}>Print Receipt</button>
          <ShareReceipt sale={sale} shop={shop.data} />
        </div>
      </Modal>
    );
  }

  return (
    // The window stays open while the sale is being saved, so the answer is always seen.
    <Modal title="Save this sale" onClose={busy ? () => {} : onClose}>
      <div className="space-y-4">
        <ul aria-label="Products in this sale" className="max-h-48 divide-y divide-slate-200 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.key} className="flex items-baseline justify-between gap-3 py-1">
              <span>
                <span className="font-semibold">{r.name}</span>
                <span className="block text-sm text-slate-600">{formatQty(r.quantity)} {r.unit} × {formatTZS(r.priceCents, true)}</span>
              </span>
              <span className="font-semibold tabular-nums">{formatTZS(lineTotalCents(r), true)}</span>
            </li>
          ))}
        </ul>

        <div className="flex items-baseline justify-between rounded-lg bg-brand-50 px-4 py-3">
          <span className="text-lg font-semibold">Total to pay</span>
          <span className="text-2xl font-bold tabular-nums" data-testid="sale-total">{formatTZS(totalCents, true)}</span>
        </div>

        <div>
          <p className="mb-2 font-semibold">How is the customer paying?</p>
          {methods.loading && !methods.data ? <Spinner /> : active.length === 0 ? (
            <Alert kind="error">No payment method is switched on. Ask the Owner to check Settings → Payment methods.</Alert>
          ) : (
            <PaymentLines methods={active} lines={lines} onChange={setLines} totalCents={totalCents} split={split} />
          )}
          {split && (
            <button type="button" className="btn-secondary btn-add mt-2" onClick={() => setLines((l) => [...l, newAllocation()])}>+ Add another payment</button>
          )}
          {shop.data?.split_payments_enabled && active.length > 1 && (
            <button type="button" className="mt-2 block text-sm font-semibold text-brand-700 underline" onClick={() => {
              // One method: keep the first line. More than one: keep it and add an empty second line to fill in.
              setLines((l) => (split ? l.slice(0, 1).map((x) => ({ ...x, amount: "" })) : [{ ...l[0], amount: "" }, newAllocation()]));
              setSplit((s) => !s);
            }}>
              {split ? "Pay with one method only" : "Customer is paying with more than one method"}
            </button>
          )}
        </div>

        {cartProblem ? <Alert kind="error">{cartProblem}</Alert> : (
          settlement.changeCents > 0 && paymentProblem === null ? (
            <div className="flex items-baseline justify-between rounded-lg border-2 border-amber-400 bg-amber-50 px-4 py-2">
              <span className="font-semibold">Change to give back</span>
              <span className="text-2xl font-bold tabular-nums">{formatTZS(settlement.changeCents, true)}</span>
            </div>
          ) : paymentProblem ? (
            <div className="space-y-1 rounded-lg border-2 border-red-300 bg-red-50 px-4 py-2 font-semibold text-red-900">
              {paymentProblems.map((p) => <p key={p}>⚠ {p}</p>)}
            </div>
          ) : null
        )}
        {problem && <Alert kind="error">{problem}</Alert>}

        <div className="flex flex-wrap gap-3">
          <button className="btn-primary" disabled={!ready} onClick={save}>{busy ? "Saving the sale…" : `Save sale · ${formatTZS(totalCents, true)}`}</button>
          <button className="btn-secondary btn-cancel" disabled={busy} onClick={onClose}>Back to the sale</button>
        </div>
      </div>
    </Modal>
  );
}
