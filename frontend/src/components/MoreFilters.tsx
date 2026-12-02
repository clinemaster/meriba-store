"use client";

import { useState, type ReactNode } from "react";

import { useIsDesktop } from "@/lib/useIsDesktop";

/**
 * The less-used filters above a list. On a desk screen they simply sit in the filter grid they are placed in. On a phone
 * they fold behind one button, so the list is on the first screen instead of six boxes. `active` is how many of them
 * are set, shown on the button so a filter that is hiding rows is never out of sight.
 */
export function MoreFilters({ children, active = 0 }: { children: ReactNode; active?: number }) {
  const desktop = useIsDesktop();
  const [open, setOpen] = useState(false);
  if (desktop) return <>{children}</>;
  return (
    <div className="col-span-full">
      <button type="button" className="btn-secondary w-full" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide filters" : active > 0 ? `Filters (${active} on)` : "Filters"}
      </button>
      {open && <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>}
    </div>
  );
}
