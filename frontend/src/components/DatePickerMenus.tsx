"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null;
};

function isDateInput(el: EventTarget | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.type === "date" && !el.disabled && !el.readOnly;
}

function setValue(input: HTMLInputElement, value: string) {
  if (input.value === value) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * One modern calendar for every date box. The real <input type="date"> stays (typing, forms, tests, screen readers);
 * the calendar icon at the right of the box, or Alt+↓, opens this card instead of the browser's own pop-up.
 */
export function DatePickerMenus() {
  const [open, setOpen] = useState<{ input: HTMLInputElement; rect: DOMRect } | null>(null);
  const [view, setView] = useState({ y: 0, m: 0 });
  const [mode, setMode] = useState<"days" | "months">("days");

  const close = (refocus = true) => setOpen((o) => {
    if (o && refocus) o.input.focus();
    return null;
  });

  const show = (input: HTMLInputElement) => {
    const now = new Date();
    const cur = parse(input.value) ?? { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() };
    setView({ y: cur.y, m: cur.m });
    setMode("days");
    setOpen({ input, rect: input.getBoundingClientRect() });
  };

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (isDateInput(e.target)) {
        const r = e.target.getBoundingClientRect();
        if (e.clientX > r.right - 44) {  // the calendar icon
          e.preventDefault();
          e.target.focus();
          show(e.target);
          return;
        }
      }
      if (open && !(e.target as Element | null)?.closest?.("[data-date-menu]")) close(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (open && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (!open && isDateInput(e.target) && (e.key === "F4" || (e.altKey && e.key === "ArrowDown"))) { e.preventDefault(); show(e.target); }
    };
    const onScroll = (e: Event) => {
      if (open && !(e.target as Element | null)?.closest?.("[data-date-menu]")) close(false);
    };
    const onResize = () => close(false);
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const { input, rect } = open;
  const selected = parse(input.value);
  const today = new Date();
  const todayIso = iso(today.getFullYear(), today.getMonth(), today.getDate());
  const { min, max } = input;
  const blocked = (v: string) => (min !== "" && v < min) || (max !== "" && v > max);

  const first = new Date(view.y, view.m, 1);
  const lead = (first.getDay() + 6) % 7;  // Monday first
  const cells = Array.from({ length: 42 }, (_, i) => new Date(view.y, view.m, 1 - lead + i));
  const step = (by: number) => setView((v) => { const d = new Date(v.y, v.m + by, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  const width = 304;
  const below = window.innerHeight - rect.bottom;
  const flip = below < 400 && rect.top > below;
  const style: React.CSSProperties = {
    width,
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    ...(flip ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
  };
  const pick = (v: string) => { setValue(input, v); close(); };
  const nav = "flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100";

  return createPortal(
    <div data-date-menu role="dialog" aria-label="Choose a date" style={style}
      className="fixed z-[10000] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl ring-1 ring-black/5">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label={mode === "days" ? "Previous month" : "Previous year"} className={nav}
          onClick={() => (mode === "days" ? step(-1) : setView((v) => ({ ...v, y: v.y - 1 })))}>‹</button>
        <button type="button" className="rounded-lg px-3 py-1.5 text-[15px] font-bold text-slate-800 hover:bg-slate-100"
          onClick={() => setMode((m) => (m === "days" ? "months" : "days"))}>
          {mode === "days" ? `${MONTHS[view.m]} ${view.y}` : view.y} <span aria-hidden className="text-teal-600">▾</span>
        </button>
        <button type="button" aria-label={mode === "days" ? "Next month" : "Next year"} className={nav}
          onClick={() => (mode === "days" ? step(1) : setView((v) => ({ ...v, y: v.y + 1 })))}>›</button>
      </div>

      {mode === "months" ? (
        <div className="grid grid-cols-3 gap-1.5 py-1">
          {MONTHS.map((name, m) => (
            <button key={name} type="button" onClick={() => { setView({ y: view.y, m }); setMode("days"); }}
              className={`rounded-xl py-2.5 text-sm font-semibold ${m === view.m ? "bg-teal-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}>{name.slice(0, 3)}</button>
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-7 text-center text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {WEEKDAYS.map((w) => <span key={w} className="py-1">{w}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-y-0.5">
            {cells.map((c) => {
              const v = iso(c.getFullYear(), c.getMonth(), c.getDate());
              const inMonth = c.getMonth() === view.m;
              const isSel = selected !== null && v === iso(selected.y, selected.m, selected.d);
              const isToday = v === todayIso;
              return (
                <button key={v} type="button" disabled={blocked(v)} aria-label={v} aria-pressed={isSel} onClick={() => pick(v)}
                  className={`mx-auto flex h-10 w-10 items-center justify-center rounded-full text-sm transition-colors disabled:cursor-not-allowed disabled:text-slate-300 ${
                    isSel ? "bg-teal-600 font-bold text-white shadow"
                      : isToday ? "font-bold text-teal-700 ring-2 ring-teal-500 hover:bg-teal-50"
                        : inMonth ? "font-medium text-slate-800 hover:bg-slate-100" : "text-slate-300 hover:bg-slate-50"}`}>
                  {c.getDate()}
                </button>
              );
            })}
          </div>
        </>
      )}

      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
        <button type="button" disabled={blocked(todayIso)} className="rounded-lg px-3 py-1.5 text-sm font-bold text-teal-700 hover:bg-teal-50 disabled:opacity-40" onClick={() => pick(todayIso)}>Today</button>
        {!input.required && <button type="button" className="rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-500 hover:bg-slate-100" onClick={() => pick("")}>Clear</button>}
      </div>
    </div>,
    document.body,
  );
}
