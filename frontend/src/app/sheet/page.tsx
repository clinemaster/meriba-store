"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Alert, Field, Modal, PageTitle, Spinner, StockBadge, useConfirm } from "@/components/ui";
import { ColumnPicker } from "@/components/ColumnPicker";
import { StockValue, type StockValueStatement } from "@/components/StockValue";
import type { ColumnDef } from "@/lib/columns";
import { useColumnVisibility } from "@/lib/useColumnVisibility";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { addEntry, priceCart } from "@/lib/cart";
import { formatDate, formatQty, formatTZS } from "@/lib/money";
import { useLiveReload } from "@/lib/stockLevels";
import type { CurrentDay, StockStatus } from "@/lib/types";
import { useIsDesktop } from "@/lib/useIsDesktop";
import { useLoad } from "@/lib/useLoad";

import { Checkout } from "./Checkout";
import { ProductList } from "./ProductList";
import { SaleCart } from "./SaleCart";
import { useCart, usePacks } from "./useCart";

/** The Daily Sheet: the shop's Excel worksheet for one day, with the workbook's headings, order and formulas. */
type Line = {
  number: number; product: number | null; details: string; unit: string; opening: string | null; purchases: string | null;
  total_stock: string | null; sales: string | null; closing_stock: string | null; purchase_price?: string | null;
  sales_price: string | null; total_sales: string | null; profit?: string | null; stock: string | null; total_purchases?: string | null;
  other_movements: string; recorded_sales_value: string | null; differs_from_recorded: boolean;
  source?: string; formula_differs?: string[]; incomplete?: boolean; approved_profit?: string | null;
  stock_status?: StockStatus;  // today's sheet only
};
type EmptyCell = {
  id: number; date: string; worksheet: string; row: number; product: string; sales: string; purchase_price: string | null;
  sales_price: string | null; formula_would_give: string | null;
  correction: { approved_value: string; reason: string; approved_by: string; approved_at: string } | null;
};
type EmptyCells = { cells: EmptyCell[]; count: number; awaiting_review: number };
type Sheet = {
  date: string; source: "LIVE" | "CLOSED" | "EXCEL" | "NONE"; note: string; lines: Line[];
  totals: Record<string, string>;
  previous_date: string | null; next_date: string | null; columns: { key: string; label: string }[];
  lines_with_other_movements: number; lines_differing_from_recorded: number; lines_where_formula_differs: number;
  stock_value?: StockValueStatement | null;  // Owner and Accountant only
};

// Shown as plain numbers with thousands separators, the way the workbook shows them (no "TZS" on every cell).
const n = (value: string | null | undefined, blankZero = false) =>
  value === null || value === undefined || value === "" ? "" : blankZero && Number(value) === 0 ? "" : formatQty(value);

const KIND = { LIVE: "info", CLOSED: "success", EXCEL: "warning", NONE: "info" } as const;
const BLANK_ZERO = new Set(["purchases", "sales"]);

export default function DailySheetPage() {
  const [date, setDate] = useState("");
  const sheet = useLoad<Sheet>(`/daily-sheet/${date ? `?date=${date}` : ""}`);
  const current = useLoad<CurrentDay>("/day/current/");
  // Today's sheet keeps up with sales made at the other tills; a past sheet never changes.
  useLiveReload(() => { if (sheet.data?.source === "LIVE") sheet.reload(); });
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [paying, setPaying] = useState(false);
  const [checkoutRefreshing, setCheckoutRefreshing] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ number: number; message: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const data = sheet.data;
  const defs = useMemo<ColumnDef[]>(() => [
    ...(data?.columns ?? []).map((c) => ({ ...c, essential: c.key === "number" || c.key === "details" })),
    ...(data && data.lines_with_other_movements > 0 ? [{ key: "other", label: "Other" }] : []),
  ], [data]);
  const cols = useColumnVisibility("daily-sheet", defs);
  const shown = (data?.columns ?? []).filter((c) => cols.show(c.key));
  const showOther = (data?.lines_with_other_movements ?? 0) > 0 && cols.show("other");
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = (data?.lines ?? []).filter((l) => words.every((w) => l.details.toLowerCase().includes(w)));

  // Purchase prices and profit are sent to the Owner and Accountant only; the cashier's sheet has no such columns.
  const office = !!data?.columns.some((c) => c.key === "profit");
  // Sales are typed on today's sheet by whoever has started their day at the till.
  const canType = data?.source === "LIVE" && !!current.data?.shift && data.date === current.data.today;
  // On a phone, the person selling gets a list of products with the quantity box beside each, not the wide sheet.
  const desktop = useIsDesktop();
  const [fullSheet, setFullSheet] = useState(false);
  const list = canType && !desktop && !fullSheet;

  // The sale being put together. Its prices and stock come from today's sheet, so it is only shown with it.
  const cart = useCart(current.data?.shift?.id ?? null);
  const packs = usePacks(cart.entries.map((e) => e.productId), data);
  const rows = canType ? priceCart(cart.entries, data.lines, packs) : [];
  const inSale = (product: number | null) => rows.filter((r) => r.productId === product).reduce((sum, r) => sum + r.quantity * (r.factor ?? 1), 0);

  function add(line: Line) {
    const quantity = Number(typed[line.number]);
    if (line.product === null || !Number.isInteger(quantity) || quantity <= 0) return;
    const left = Number(line.closing_stock ?? 0);
    const already = inSale(line.product);
    if (already + quantity > left) {
      setRefused({ number: line.number, message: `Only ${formatQty(left)} left in stock${already ? `, and ${formatQty(already)} already in this sale` : ""}.` });
      return;
    }
    setSaved(null);
    setRefused(null);
    const added = { productId: line.product, unitId: null, name: line.details, quantity: String(quantity) };
    cart.change((entries) => addEntry(entries, added));
    setTyped((t) => ({ ...t, [line.number]: "" }));
  }

  return (
    <div className="space-y-4">
      <PageTitle title="Daily Sheet"
        help="The same sheet you keep in Excel, one for each day, with the same columns and the same sums. Type the quantity sold against a product and the sheet works out the rest, and carries each product's closing stock forward as the next day's opening stock." />

      {office && (
        <div className="card flex flex-wrap items-end gap-3">
          <button className="btn-secondary" disabled={!data?.previous_date} onClick={() => data?.previous_date && setDate(data.previous_date)}>← Previous sheet</button>
          <div className="w-52"><Field label="Sheet for">{(p) => <input {...p} type="date" className="input" value={date || data?.date || ""} onChange={(e) => setDate(e.target.value)} />}</Field></div>
          <button className="btn-secondary" disabled={!data?.next_date} onClick={() => data?.next_date && setDate(data.next_date)}>Next sheet →</button>
          <button className="btn-secondary" onClick={() => setDate("")}>Today</button>
          {data && data.lines.length > 0 && <a className="btn-secondary btn-download ml-auto" href={`/api/v1/daily-sheet/?date=${data.date}&download=csv`}>Download for Excel (CSV)</a>}
        </div>
      )}

      {sheet.loading && !data ? <Spinner /> : sheet.error || !data ? <Alert kind="error">{sheet.error}</Alert> : (
        <>
          <Alert kind={KIND[data.source]}><strong>{formatDate(data.date)}.</strong> {data.note}</Alert>
          {saved && <Alert kind="success">{saved}</Alert>}
          {canType && list && <Alert kind="info">Type a quantity and press Add to sale for each product the customer is buying, then press Take payment once.</Alert>}
          {canType && !list && <Alert kind="info">To record a sale, type the quantity sold in the “Add to Sales” box beside each product the customer is buying and press Add. Then press Take payment once, for one receipt. The Sales column changes when the sale is saved.</Alert>}
          {data.lines.length > 1 && (
            <div className="max-w-md"><Field label="Find a product on the sheet">{(p) => <input {...p} className="input" value={find} autoComplete="off" placeholder="Type part of the name" onChange={(e) => setFind(e.target.value)} />}</Field></div>
          )}
          {data.source === "NONE" && !office && (
            <div className="card max-w-xl space-y-3"><p>Start your day to open today&apos;s sheet.</p><Link href="/day/start" className="btn-primary">Start Day</Link></div>
          )}
          {data.source === "LIVE" && !current.loading && !current.data?.shift && (
            <Alert kind="info">Sales can be typed on this sheet by the person who has started their day at the till. <Link className="font-semibold underline" href="/day/start">Start Day</Link></Alert>
          )}
          {!list && data.lines_where_formula_differs > 0 && (
            <Alert kind="warning">On {data.lines_where_formula_differs} line(s) a figure written in the workbook is not what the workbook&apos;s own formula gives (usually an empty cell). They are marked ⚠ and shown as written; nothing has been corrected.</Alert>
          )}
          {!list && data.lines_with_other_movements > 0 && (
            <Alert kind="info">{data.lines_with_other_movements} line(s) also had a return, a count correction or a breakage, which the Excel sheet has no column for. It is shown under “Other” so that closing stock still adds up.</Alert>
          )}
          {!list && data.lines_differing_from_recorded > 0 && (
            <Alert kind="info">On {data.lines_differing_from_recorded} line(s) the money actually taken differs from Sales × Sales price (a refund, a package sold at its own price, or a price changed during the day). The sheet keeps the Excel sum; the amount taken is shown beside it.</Alert>
          )}

          {canType && !desktop && (
            <button type="button" className="btn-secondary w-full sm:w-auto sm:self-start" onClick={() => setFullSheet((f) => !f)}>
              {fullSheet ? "Show the product list" : "Show the full sheet"}
            </button>
          )}
          {list && (visible.length > 0 ? (
            <ProductList lines={visible} typed={typed} inSale={inSale} refused={refused}
              onType={(number, value) => { setRefused(null); setTyped((t) => ({ ...t, [number]: value })); }}
              onAdd={(l) => add(visible.find((v) => v.number === l.number)!)} />
          ) : <p className="text-slate-600">{data.lines.length === 0 ? data.note : "No product matches what you typed."}</p>)}
          {!list && <div className="card overflow-x-auto p-0">
            {data.lines.length > 0 && (
              <div className="flex flex-wrap justify-end gap-2 p-3 pb-0">
                {!office && canType && <a className="btn-secondary btn-download" href={`/api/v1/daily-sheet/?date=${data.date}&download=csv`}>Download for Excel (CSV)</a>}
                <ColumnPicker visibility={cols} />
              </div>
            )}
            {data.lines.length === 0 ? <p className="p-6 text-slate-600">{data.note}{office && " Use the arrows to move to a day that has a sheet."}</p> : (
              <table className="table">
                <thead className="sticky top-0 bg-white">
                  <tr>
                    {shown.map((c) => <th key={c.key} className={c.key === "number" || c.key === "details" ? "" : "num"}>{c.label}</th>)}
                    {showOther && <th className="num">Other</th>}
                    {canType && <th>Add to Sales</th>}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((l) => {
                    const flagged = new Set(l.formula_differs ?? []);
                    const left = Number(l.closing_stock ?? 0);
                    return (
                      <tr key={`${l.number}-${l.details}`}>
                        {shown.map((c) => {
                          const value = (l as unknown as Record<string, string | number | null>)[c.key];
                          if (c.key === "number") return <td key={c.key}>{l.number}</td>;
                          if (c.key === "details") return (
                            <td key={c.key} className="whitespace-nowrap font-semibold" title={l.source}>{l.details}{l.incomplete && <span className="ml-1 text-sm font-normal text-amber-800" title="Affected by an open exception in Excel History">⚠</span>}</td>
                          );
                          const text = n(value as string | null, BLANK_ZERO.has(c.key));
                          const warn = flagged.has(c.key);
                          return (
                            <td key={c.key} className={`num ${c.key === "closing_stock" ? "font-semibold" : ""} ${warn ? "bg-amber-50 font-semibold" : ""}`}
                              title={warn ? "Written differently in the workbook from what its formula gives" : undefined}>
                              {c.key === "closing_stock" && l.stock_status && !warn ? <StockBadge status={l.stock_status} quantity={String(value ?? 0)} /> : warn ? `⚠ ${text || "(empty)"}` : text}
                              {c.key === "profit" && l.approved_profit && <span className="block text-sm font-normal text-slate-700" title="Approved by the Owner. The workbook's cell is still empty.">Owner approved {n(l.approved_profit)}</span>}
                              {c.key === "total_sales" && l.differs_from_recorded && <span className="block text-sm text-slate-600" title="Money actually taken for this product, after refunds">taken {n(l.recorded_sales_value)}</span>}
                            </td>
                          );
                        })}
                        {showOther && <td className="num">{Number(l.other_movements) ? `${Number(l.other_movements) > 0 ? "+" : ""}${n(l.other_movements)}` : ""}</td>}
                        {canType && (
                          <td>
                            {l.product && left > 0 ? (
                              <>
                                <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); add(l); }}>
                                  <input aria-label={`Quantity of ${l.details} sold`} className="input min-h-[2.5rem] w-20 text-center" inputMode="numeric" placeholder="0"
                                    value={typed[l.number] ?? ""} onChange={(e) => { setRefused(null); setTyped((t) => ({ ...t, [l.number]: e.target.value.replace(/\D/g, "") })); }} />
                                  <button className="btn-secondary btn-add" disabled={!Number(typed[l.number])} aria-label={`Add ${l.details} to the sale`}>Add</button>
                                </form>
                                {inSale(l.product) > 0 && <span className="block text-sm font-semibold text-brand-700">{formatQty(inSale(l.product))} in this sale</span>}
                                {refused?.number === l.number && <span role="alert" className="block text-sm font-semibold text-red-800">⚠ {refused.message}</span>}
                              </>
                            ) : <span className="text-sm text-slate-600">{l.product ? "Out of stock" : ""}</span>}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-bold">
                    {shown.map((c) => <td key={c.key} className={c.key === "details" ? "" : "num"}>{c.key === "details" ? "TOTAL" : c.key === "number" ? "" : n(data.totals[c.key])}</td>)}
                    {showOther && <td />}
                    {canType && <td />}
                  </tr>
                </tfoot>
              </table>
            )}
          </div>}

          {checkoutError && <Alert kind="error">{checkoutError}</Alert>}
          {rows.length > 0 && (
            <SaleCart rows={rows} unconfirmed={cart.unconfirmed} disabled={!cart.ready || checkoutRefreshing || paying} onChange={(edit) => { setRefused(null); cart.change(edit); }} onClear={cart.clear}
              onCheckout={async () => {
                if (checkoutRefreshing || paying) return;
                setCheckoutRefreshing(true);
                setCheckoutError(null);
                try {
                  const freshSheet = await sheet.refresh();
                  if (!freshSheet || freshSheet.source !== "LIVE" || freshSheet.date !== current.data?.today) {
                    setCheckoutError("Could not refresh today's stock and prices. Please try again.");
                    return;
                  }
                  setSaved(null);
                  setPaying(true);
                } finally {
                  setCheckoutRefreshing(false);
                }
              }} />
          )}

          {data.stock_value && (
            <section aria-label="Stock value" className="card">
              <h2 className="mb-3 text-xl font-bold">Stock value after the day&apos;s sales</h2>
              <StockValue value={data.stock_value} />
            </section>
          )}

          {office && <EmptyProfitCells onOpen={setDate} onChanged={sheet.reload} />}

          <details className="card text-sm text-slate-700">
            <summary className="cursor-pointer font-semibold">How each column is worked out (the same sums as the Excel workbook)</summary>
            <ul className="ml-5 mt-2 list-disc space-y-1">
              <li><strong>Opening stock</strong> = the previous sheet&apos;s Closing stock.</li>
              <li><strong>Closing stock</strong> = Opening stock + Add Purchases − Sales.</li>
              <li><strong>Total Sales</strong> = Sales × Sales price.</li>
              {office && <li><strong>Profit</strong> = Sales × (Sales price − Purchase price).</li>}
              <li><strong>Stock</strong> = Closing stock × Sales price (the value of what is left, at selling price).</li>
              {office && <li><strong>T.Purchases</strong> = Add Purchases × Purchase price.</li>}
            </ul>
          </details>
        </>
      )}

      {/* Outside the sheet itself, so a refresh that fails does not close the window in the middle of a sale. */}
      {paying && (
        <Checkout rows={rows} requestKey={cart.requestKey} unconfirmed={cart.unconfirmed} onUnconfirmed={cart.setUnconfirmed}
          onClose={() => setPaying(false)} onRefused={sheet.reload}
          onSaved={(sale) => {
            cart.clear();
            setSaved(`Saved: ${sale.items.map((i) => `${formatQty(i.quantity)} ${i.unit_name} × ${i.product_name}`).join(", ")}, ${formatTZS(sale.total)}. Receipt ${sale.receipt_number}.`);
            sheet.reload();
          }} />
      )}
    </div>
  );
}

/** Profit cells the workbook left empty on a line with sales. They stay empty; only the Owner may approve a figure. */
function EmptyProfitCells({ onOpen, onChanged }: { onOpen: (date: string) => void; onChanged: () => void }) {
  const cells = useLoad<EmptyCells>("/history/empty-profit-cells/");
  const { user } = useAuth();
  const [open, setOpen] = useState<EmptyCell | null>(null);
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { confirm, confirmation, asking } = useConfirm();
  if (!cells.data || cells.data.count === 0) return null;

  async function approve() {
    if (!open || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await api(`/history/empty-profit-cells/${open.id}/correct/`, { method: "POST", body: { approved_value: value, reason } });
      setOpen(null);
      cells.reload();
      onChanged();
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card">
      <summary className="cursor-pointer font-semibold">
        Empty Profit cells in the Excel workbook: {cells.data.count} ({cells.data.awaiting_review} waiting for the Owner&apos;s review)
      </summary>
      <p className="mt-2 text-sm text-slate-700">On these lines the workbook shows sales but its Profit cell is empty. They are kept empty here and are not counted in the workbook&apos;s totals. Nothing is filled in automatically. If the Owner approves a figure, it is recorded beside the cell with the reason, the name and the date.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Sheet</th><th>Row</th><th>Product</th><th className="num">Sales</th><th className="num">Purchase price</th><th className="num">Sales price</th><th className="num">Profit in workbook</th><th className="num">The workbook&apos;s sum would give</th><th>Owner&apos;s decision</th></tr></thead>
          <tbody>
            {cells.data.cells.map((c) => (
              <tr key={c.id}>
                <td><button className="font-semibold text-brand-700 underline" onClick={() => onOpen(c.date)}>{c.worksheet}</button></td>
                <td>{c.row}</td><td>{c.product}</td><td className="num">{n(c.sales)}</td><td className="num">{n(c.purchase_price)}</td><td className="num">{n(c.sales_price)}</td>
                <td className="num">(empty)</td><td className="num">{n(c.formula_would_give)}</td>
                <td>{c.correction
                  ? <span className="text-sm">Approved {n(c.correction.approved_value)} by {c.correction.approved_by}, {formatDate(c.correction.approved_at)}. {c.correction.reason}</span>
                  : user?.role === "OWNER"
                    ? <button className="btn-secondary" onClick={() => { setOpen(c); setValue(""); setReason(""); setProblem(null); }}>Approve a figure…</button>
                    : <span className="text-sm text-slate-600">Waiting for the Owner</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal title="Approve a Profit figure" onClose={() => setOpen(null)}>
          <div className="space-y-4">
            <p>{open.worksheet}, row {open.row}: <strong>{open.product}</strong>. {n(open.sales)} sold at {n(open.sales_price)}, purchase price {n(open.purchase_price)}. The workbook&apos;s sum would give {n(open.formula_would_give) || "no figure"}.</p>
            <p className="text-sm text-slate-700">The workbook&apos;s cell stays empty. Your figure is recorded beside it and cannot be replaced afterwards.</p>
            <Field label="Approved Profit (TZS)">{(p) => <input {...p} className="input" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/[^0-9.-]/g, ""))} />}</Field>
            <Field label="Reason">{(p) => <textarea {...p} className="input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
            {problem && <Alert kind="error">{problem}</Alert>}
            <div className="flex flex-wrap gap-3">
              <button className="btn-primary" disabled={busy || asking || value === "" || reason.trim().length < 5}
                onClick={() => confirm({
                  message: `Record ${n(value)} as the approved Profit for ${open.product} (${open.worksheet}, row ${open.row})? It cannot be replaced afterwards.`,
                  yes: "Yes, record it", run: approve,
                })}>{busy ? "Saving…" : "Record the approved figure"}</button>
              <button className="btn-secondary btn-cancel" disabled={busy} onClick={() => setOpen(null)}>Cancel</button>
            </div>
          </div>
          {confirmation}
        </Modal>
      )}
    </details>
  );
}
