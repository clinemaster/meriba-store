"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { MENU_DOTS } from "@/lib/theme";

type Item = { kind: "group"; label: string } | { kind: "option"; label: string; value: string; disabled: boolean; index: number };


function isMenuSelect(el: EventTarget | null): el is HTMLSelectElement {
  return el instanceof HTMLSelectElement && !el.multiple && !el.disabled && (el.classList.contains("input") || !!el.closest(".table"));
}

function readItems(select: HTMLSelectElement): Item[] {
  const items: Item[] = [];
  Array.from(select.children).forEach((child) => {
    if (child instanceof HTMLOptGroupElement) {
      items.push({ kind: "group", label: child.label });
      Array.from(child.children).forEach((o) => {
        const opt = o as HTMLOptionElement;
        items.push({ kind: "option", label: opt.text, value: opt.value, disabled: opt.disabled || child.disabled, index: opt.index });
      });
    } else if (child instanceof HTMLOptionElement) {
      items.push({ kind: "option", label: child.text, value: child.value, disabled: child.disabled, index: child.index });
    }
  });
  return items;
}

/**
 * Turns every drop-down in the app into one modern menu: rounded card, coloured dots, a tick on the chosen row.
 * The real <select> stays in the page (forms, labels, tests and screen readers keep working); this only replaces its list.
 */
export function SelectMenus() {
  const [open, setOpen] = useState<{ select: HTMLSelectElement; items: Item[]; rect: DOMRect } | null>(null);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);

  const close = (refocus = true) => {
    setOpen((o) => {
      if (o) {
        delete o.select.dataset.open;
        if (refocus) o.select.focus();
      }
      return null;
    });
  };

  const show = (select: HTMLSelectElement) => {
    const items = readItems(select);
    select.dataset.open = "true";
    setActive(items.findIndex((i) => i.kind === "option" && i.index === select.selectedIndex));
    setOpen({ select, items, rect: select.getBoundingClientRect() });
  };

  const choose = (select: HTMLSelectElement, value: string) => {
    if (select.value !== value) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    close();
  };

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (isMenuSelect(e.target)) {
        e.preventDefault();
        e.target.focus();
        if (e.target.dataset.open) close(false);
        else show(e.target);
      } else if (open && !(e.target as Element | null)?.closest?.("[data-select-menu]")) {
        close(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (open) {
        const options = open.items.map((it, i) => (it.kind === "option" && !it.disabled ? i : -1)).filter((i) => i >= 0);
        const at = options.indexOf(active);
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
        else if (e.key === "ArrowDown") { e.preventDefault(); setActive(options[Math.min(at + 1, options.length - 1)] ?? -1); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setActive(options[Math.max(at - 1, 0)] ?? -1); }
        else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          const it = open.items[active];
          if (it?.kind === "option") choose(open.select, it.value);
        } else if (e.key === "Tab") close(false);
      } else if (isMenuSelect(e.target) && (e.key === "Enter" || e.key === " " || (e.altKey && e.key === "ArrowDown"))) {
        e.preventDefault();
        show(e.target);
      }
    };
    const onScroll = (e: Event) => {
      if (open && !(e.target as Element | null)?.closest?.("[data-select-menu]")) close(false);
    };
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", () => close(false));
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  if (!open) return null;
  const { select, items, rect } = open;
  const below = window.innerHeight - rect.bottom;
  const flip = below < 260 && rect.top > below;
  const style: React.CSSProperties = {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 200) - 8)),
    minWidth: Math.max(rect.width, 200),
    maxHeight: Math.min(320, (flip ? rect.top : below) - 16),
    ...(flip ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
  };
  let dot = -1;

  return createPortal(
    <div ref={listRef} data-select-menu role="listbox" aria-label={select.getAttribute("aria-label") ?? undefined}
      className="fixed z-[10000] overflow-y-auto rounded-2xl border border-slate-200 bg-white py-2 shadow-2xl ring-1 ring-black/5" style={style}>
      {items.map((it, i) => {
        if (it.kind === "group") {
          return <div key={`g${i}`} className="mx-2 mt-2 border-t border-slate-100 px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-slate-400 first:mt-0 first:border-0 first:pt-1">{it.label}</div>;
        }
        const selected = it.index === select.selectedIndex;
        dot += 1;
        return (
          <div key={`o${i}`} role="option" aria-selected={selected} aria-disabled={it.disabled} data-active={i === active}
            onMouseEnter={() => !it.disabled && setActive(i)}
            onClick={() => !it.disabled && choose(select, it.value)}
            className={`mx-2 flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] ${it.disabled ? "cursor-not-allowed text-slate-300" : "text-slate-800"} ${i === active ? "bg-slate-100" : ""} ${selected ? "font-semibold" : "font-medium"}`}>
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: MENU_DOTS[dot % MENU_DOTS.length] }} />
            <span className="flex-1 truncate">{it.label || "—"}</span>
            {selected && <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-slate-700" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5l4 4 8-9" /></svg>}
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
