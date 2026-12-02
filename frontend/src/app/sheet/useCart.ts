"use client";

import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { CartEntry, Pack } from "@/lib/cart";
import type { Product } from "@/lib/types";

type State = {
  shiftId: number | null;
  // One key for one sale. It stays the same while the sale is retried, so it can only ever be saved once.
  requestKey: string;
  entries: CartEntry[];
  /** A save was sent and no clear answer came back: the sale may or may not be saved. */
  unconfirmed: boolean;
};

const fresh = (shiftId: number | null): State => ({ shiftId, requestKey: "", entries: [], unconfirmed: false });
const storageKey = (shiftId: number) => `meriba.cart.${shiftId}`;

function restore(shiftId: number): State | null {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(storageKey(shiftId)) ?? "null");
    if (!kept || typeof kept.requestKey !== "string" || !kept.requestKey || !Array.isArray(kept.entries)) return null;
    return { shiftId, requestKey: kept.requestKey, entries: kept.entries, unconfirmed: kept.unconfirmed === true };
  } catch {
    return null; // storage switched off or unreadable: start an empty sale
  }
}

/**
 * The sale in progress for one shift. It is kept in this browser tab, so looking at another page or reloading
 * does not lose it, and a retry after a reload still uses the same key.
 */
export function useCart(shiftId: number | null) {
  const [state, setState] = useState<State>(() => fresh(null));
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(false);
    setState((shiftId !== null && restore(shiftId)) || fresh(shiftId));
    setReady(true);
  }, [shiftId]);

  useEffect(() => {
    if (state.shiftId === null) return;
    try {
      if (state.entries.length === 0) window.sessionStorage.removeItem(storageKey(state.shiftId));
      else window.sessionStorage.setItem(storageKey(state.shiftId), JSON.stringify(state));
    } catch {
      /* storage switched off: the sale is then kept only while this page stays open */
    }
  }, [state]);

  /** Emptying the sale also ends its key: the next thing added is a new sale. */
  const change = useCallback((edit: (entries: CartEntry[]) => CartEntry[]) => {
    setState((s) => {
      const entries = edit(s.entries);
      return entries.length ? { ...s, entries, requestKey: s.requestKey || crypto.randomUUID() } : fresh(s.shiftId);
    });
  }, []);
  const clear = useCallback(() => setState((s) => fresh(s.shiftId)), []);
  const setUnconfirmed = useCallback((unconfirmed: boolean) => setState((s) => ({ ...s, unconfirmed })), []);

  const current = state.shiftId === shiftId;
  return {
    ready: ready && current, entries: current ? state.entries : [], requestKey: current ? state.requestKey : "", unconfirmed: current && state.unconfirmed,
    change, clear, setUnconfirmed,
  };
}

/** The packages of each product in the sale, looked up again whenever `revision` changes so prices stay current. */
export function usePacks(productIds: number[], revision: unknown): Record<number, Pack[] | undefined> {
  const [packs, setPacks] = useState<Record<number, Pack[]>>({});
  const wanted = Array.from(new Set(productIds)).sort((a, b) => a - b).join(",");
  useEffect(() => {
    let listening = true;
    for (const id of wanted.split(",").filter(Boolean)) {
      api<Product>(`/products/${id}/`).then(
        (product) => {
          if (listening) setPacks((p) => ({ ...p, [Number(id)]: (product.units ?? []).filter((u) => u.is_active && u.is_verified) }));
        },
        () => { /* asked again at the next refresh; until then a package line says its price is being checked */ },
      );
    }
    return () => { listening = false; };
  }, [wanted, revision]);
  return packs;
}
