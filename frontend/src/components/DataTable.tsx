"use client";

import { useMemo, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

import { Alert, Spinner } from "@/components/ui";
import { alignOf, cellContent, isNumeric, nextOrdering, parseOrdering, sortRows, type TableColumn } from "@/lib/table";
import { LABELS } from "@/lib/theme";
import { useIsDesktop } from "@/lib/useIsDesktop";
import type { ColumnVisibility } from "@/lib/useColumnVisibility";

/**
 * The one table used across MERIBA. Pages give it their columns and rows and keep their own business rules;
 * it draws the headings, cells, sorting, row actions, totals and the loading, problem and empty states the same way everywhere.
 * On a phone or a tablet held upright (below 1024px) each row becomes a card instead of a wide table that scrolls sideways.
 *
 * Sorting: pass `sort` when the server sorts (the page sends `ordering` to the API and keeps paging right);
 * otherwise sortable columns are sorted here, which suits tables that load every row at once.
 */
export type DataTableProps<T> = {
  /** Names the table for screen readers, e.g. "Products". */
  label: string;
  columns: TableColumn<T>[];
  /** From useColumnVisibility: the person's chosen columns and order. Without it every column shows in the table's order. */
  visibility?: ColumnVisibility<TableColumn<T>>;
  rows: T[] | undefined;
  rowKey: (row: T) => string | number;
  loading?: boolean;
  error?: string | null;
  /** What to say when there are no rows. */
  empty?: ReactNode;
  sort?: { ordering: string; onSort: (ordering: string) => void };
  /** Starting order for sorting done here, e.g. "name" or "-date". */
  defaultOrdering?: string;
  /** The row's buttons. Use ActionButton; they are laid out side by side at the end of the row. */
  actions?: (row: T) => ReactNode;
  actionsLabel?: string;
  rowClassName?: (row: T) => string;
  /** A totals row. `values` are keyed by column; the label fills the columns before the first total. */
  totals?: { label: ReactNode; values: Partial<Record<string, ReactNode>> };
  className?: string;
  /** Every table starts with an S/No column. Pass `serial={false}` to leave it out. */
  serial?: boolean;
  /** Rows before this page, so numbering carries on across pages: (page - 1) * pageSize. */
  serialOffset?: number;
};

const ALIGN = { left: "", center: "text-center", right: "num" } as const;

export function DataTable<T>({
  label, columns, visibility, rows, rowKey, loading = false, error = null, empty = "Nothing to show.",
  sort, defaultOrdering = "", actions, actionsLabel = "Actions", rowClassName, totals, className = "",
  serial = true, serialOffset = 0,
}: DataTableProps<T>) {
  const desktop = useIsDesktop();
  const [localOrdering, setLocalOrdering] = useState(defaultOrdering);
  const ordering = sort ? sort.ordering : localOrdering;
  const setOrdering = (value: string) => (sort ? sort.onSort(value) : setLocalOrdering(value));
  const onSort = (key: string) => (sort ? sort.onSort(nextOrdering(sort.ordering, key)) : setLocalOrdering((o) => nextOrdering(o, key)));

  // Hidden columns are left out entirely: no heading, no cell, nothing worked out for them.
  const shown = useMemo(
    () => (visibility ? visibility.ordered.filter((c) => visibility.show(c.key)) : columns),
    [visibility, columns],
  );
  const sorted = useMemo(
    () => (sort || !rows ? rows ?? [] : sortRows(rows, columns, localOrdering)),
    [sort, rows, columns, localOrdering],
  );

  if (loading) return <Spinner />;
  if (error) return <Alert kind="error">{error}</Alert>;
  if (sorted.length === 0) return <p className="p-4 text-slate-600">{empty}</p>;

  if (!desktop) {
    return (
      <Cards label={label} shown={shown} rows={sorted} rowKey={rowKey} actions={actions} rowClassName={rowClassName} totals={totals}
        ordering={ordering} onOrdering={setOrdering} className={className} />
    );
  }

  const active = parseOrdering(ordering);
  const width = shown.length + (actions ? 1 : 0) + (serial ? 1 : 0);

  return (
    // `relative` keeps the screen-reader-only heading text inside the scroll box; without it, it can widen the whole page on a phone.
    <div className="relative overflow-x-auto">
      <table className={`table ${className}`} aria-label={label}>
        <thead>
          <tr>
            {serial && <th scope="col" className="num w-14 whitespace-nowrap">{LABELS.serial}</th>}
            {shown.map((c) => {
              const key = c.sortKey ?? c.key;
              const on = !!ordering && active.key === key;
              return (
                <th key={c.key} scope="col" className={`whitespace-nowrap ${ALIGN[alignOf(c)]}`.trim()} style={{ width: c.width, minWidth: c.minWidth, maxWidth: c.maxWidth }}
                  aria-sort={!c.sortable ? undefined : !on ? "none" : active.desc ? "descending" : "ascending"}>
                  {c.sortable ? (
                    <button type="button" className="th-sort" title={c.help ? `${c.help}. Press to sort.` : "Press to sort."} onClick={() => onSort(key)}>
                      {c.label}<span aria-hidden>{on ? (active.desc ? " ▼" : " ▲") : ""}</span>
                    </button>
                  ) : c.help ? <span title={c.help}>{c.label}</span> : c.label}
                </th>
              );
            })}
            {actions && <th scope="col" className="text-right"><span className="sr-only">{actionsLabel}</span></th>}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, i) => (
            <tr key={rowKey(row)} className={rowClassName?.(row)}>
              {serial && <td className="num">{serialOffset + i + 1}</td>}
              {shown.map((c) => {
                const extra = typeof c.className === "function" ? c.className(row) : c.className ?? "";
                return <td key={c.key} className={`${ALIGN[alignOf(c)]} ${extra}`.trim() || undefined} style={c.maxWidth ? { maxWidth: c.maxWidth } : undefined}>{cellContent(c, row)}</td>;
              })}
              {actions && <td className="actions-cell"><div className="row-actions">{actions(row)}</div></td>}
            </tr>
          ))}
        </tbody>
        {totals && <TotalsFooter shown={shown} totals={totals} width={width} trailing={!!actions} serial={serial} />}
      </table>
    </div>
  );
}

/**
 * The phone layout: one card for each row. The row's main column is its heading, the other columns are small
 * label-and-value pairs in two columns, and the row's buttons sit along the bottom at a size a finger can press.
 */
function Cards<T>({ label, shown, rows, rowKey, actions, rowClassName, totals, ordering, onOrdering, className }: {
  label: string; shown: TableColumn<T>[]; rows: T[]; rowKey: (row: T) => string | number; actions?: (row: T) => ReactNode;
  rowClassName?: (row: T) => string; totals?: DataTableProps<T>["totals"]; ordering: string; onOrdering: (ordering: string) => void; className: string;
}) {
  const heading = shown.find((c) => c.primary) ?? shown.find((c) => c.essential && !isNumeric(c)) ?? shown.find((c) => !isNumeric(c)) ?? shown[0];
  const rest = shown.filter((c) => c !== heading);
  const sortable = shown.filter((c) => c.sortable);
  const extra = (c: TableColumn<T>, row: T) => (typeof c.className === "function" ? c.className(row) : c.className ?? "");
  const known = sortable.some((c) => [c.sortKey ?? c.key, `-${c.sortKey ?? c.key}`].includes(ordering));
  return (
    <div className={`space-y-3 ${className}`}>
      {sortable.length > 0 && (
        <div className="flex items-center gap-2">
          <label htmlFor={`sort-${label}`} className="font-semibold">Sort by</label>
          <select id={`sort-${label}`} className="input w-auto min-w-0 flex-1" value={known ? ordering : ""} onChange={(e) => onOrdering(e.target.value)}>
            {!known && <option value="">Default order</option>}
            {sortable.flatMap((c) => {
              const key = c.sortKey ?? c.key;
              return [<option key={key} value={key}>{c.label} ↑</option>, <option key={`-${key}`} value={`-${key}`}>{c.label} ↓</option>];
            })}
          </select>
        </div>
      )}
      <ul aria-label={label} className="grid gap-3 sm:grid-cols-2">
        {rows.map((row) => (
          <li key={rowKey(row)} className={`card ${rowClassName?.(row) ?? ""}`.trim()}>
            <div className={`text-lg font-semibold ${heading ? extra(heading, row) : ""}`.trim()}>{heading && cellContent(heading, row)}</div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
              {rest.map((c) => (
                <div key={c.key} className="min-w-0">
                  <dt className="text-sm font-semibold text-ink-muted">{c.label}</dt>
                  <dd className={`break-words ${extra(c, row)}`.trim()}>{cellContent(c, row) || "—"}</dd>
                </div>
              ))}
            </dl>
            {actions && <div className="mt-3 flex flex-wrap gap-2">{actions(row)}</div>}
          </li>
        ))}
      </ul>
      {totals && (
        <div className="card border-2 font-bold">
          <p>{totals.label}</p>
          <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
            {shown.filter((c) => c.key in totals.values).map((c) => (
              <div key={c.key}><dt className="text-sm font-semibold text-ink-muted">{c.label}</dt><dd>{totals.values[c.key]}</dd></div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

function TotalsFooter<T>({ shown, totals, width, trailing, serial }: {
  shown: TableColumn<T>[]; totals: NonNullable<DataTableProps<T>["totals"]>; width: number; trailing: boolean; serial: boolean;
}) {
  const lead = shown.findIndex((c) => c.key in totals.values);
  const labelRow = <tr className="font-bold"><td colSpan={width}>{totals.label}</td></tr>;
  // No total column showing, or the first one is the first column: the label gets its own row.
  if (lead === -1) return <tfoot>{labelRow}</tfoot>;
  return (
    <tfoot>
      {lead === 0 && labelRow}
      <tr className="font-bold">
        {lead > 0 ? <td colSpan={lead + (serial ? 1 : 0)}>{totals.label}</td> : serial && <td />}
        {shown.slice(lead).map((c) => <td key={c.key} className={ALIGN[alignOf(c)] || undefined}>{totals.values[c.key] ?? ""}</td>)}
        {trailing && <td />}
      </tr>
    </tfoot>
  );
}

/** Above a table: what is showing on the left; the column picker and downloads together on the right. */
export function TableToolbar({ summary, children }: { summary?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div className="text-slate-700">{summary}</div>
      {children && <div className="no-print ml-auto flex flex-wrap items-center gap-1">{children}</div>}
    </div>
  );
}

/** Download links for the server's exports. The server builds the file, so it always holds every row the filters cover. */
export function ExportLinks({ links }: { links: { label: string; href: string }[] }) {
  return <>{links.map((l) => <a key={l.href} className="btn-sm" href={l.href}>{l.label}</a>)}</>;
}

export function Pagination({ page, pages, onPage, label = "Pages" }: { page: number; pages: number; onPage: (page: number) => void; label?: string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label={label} className="no-print mt-2 flex items-center justify-end gap-2">
      <button type="button" className="btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="text-sm">Page {page} of {pages}</span>
      <button type="button" className="btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}

const TONE = { default: "btn-table", primary: "btn-table btn-table-primary", danger: "btn-table btn-table-danger" } as const;

/** A compact button for a table row. Give it a label that names the row when the text alone is vague (aria-label). */
export function ActionButton({ tone = "default", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TONE }) {
  return <button type="button" className={`${TONE[tone]} ${className}`.trim()} {...props} />;
}
