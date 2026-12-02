"use client";

import { useSyncExternalStore } from "react";

/** The width from which the menu is always showing and screens can hold wide tables (Tailwind's `lg`). */
export const DESKTOP = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const query = window.matchMedia(DESKTOP);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const now = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(DESKTOP).matches : true);

/**
 * False on a phone or a tablet held upright, true from 1024px. Screens use it to choose a different layout (cards or
 * a list instead of a wide table), not just a different size. Where the browser cannot say, it is true.
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, now, () => true);
}
