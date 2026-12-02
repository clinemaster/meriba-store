"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { groupOf, isActive, navGroupsFor, type NavGroup, type NavIcon } from "@/lib/nav";
import type { Role } from "@/lib/types";

const GROUP_ICONS: Record<NavGroup, NavIcon> = {
  Selling: "receipt",
  Stock: "box",
  "Money & Reports": "chart",
  Admin: "settings",
};

/**
 * 3D icons from Microsoft's Fluent Emoji set (MIT licence, see public/icons/3d/LICENSE-fluentui-emoji.txt),
 * kept in public/icons/3d so the menu needs no internet. Each file is named after its NavIcon.
 */
function SidebarIcon({ name }: { name: NavIcon }) {
  return <img src={`/icons/3d/${name}.png`} alt="" aria-hidden="true" width={28} height={28} draggable={false} className="h-7 w-7 shrink-0 select-none nav-icon" />;
}

/** The page on screen: a lighter band, bold white text and a teal bar on its left edge (more than colour alone). */
const CURRENT_BAR = "shadow-[inset_3px_0_0_#5eead4,0_4px_14px_-4px_rgba(20,184,166,0.55)]";
const ACTIVE_BG = "bg-gradient-to-r from-teal-600 to-emerald-500";
const HOVER = "hover:bg-white/10 hover:text-white";

/**
 * The sidebar menu: four groups that open and close on a click. Several can be open at once.
 * The group holding the page on screen opens by itself, so the current page is always shown highlighted.
 */
export function SidebarNav({ role, pathname }: { role: Role; pathname: string }) {
  const groups = navGroupsFor(role);
  const current = groupOf(role, pathname);
  const [open, setOpen] = useState<Set<NavGroup>>(() => new Set(current ? [current] : []));

  // Going to a page in a closed group opens that group; groups already open stay open.
  useEffect(() => {
    if (current) setOpen((was) => (was.has(current) ? was : new Set(was).add(current)));
  }, [current]);

  function toggle(group: NavGroup) {
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(group)) next.add(group);
      return next;
    });
  }

  return (
    <>
      {groups.map(({ group, items }) => {
        const expanded = open.has(group);
        const id = `menu-group-${group.toLowerCase().replace(/[^a-z]+/g, "-")}`;
        const holdsCurrent = group === current;
        return (
          <div key={group} className="mb-1.5">
            <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => toggle(group)}
              className={`flex min-h-11 w-full nav-group items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] font-bold uppercase tracking-wider transition-colors ${
                holdsCurrent && !expanded
                  ? `${ACTIVE_BG} text-white ${CURRENT_BAR}`
                  : `text-slate-300 ${HOVER}`
              }`}>
              <span className="flex items-center gap-3"><SidebarIcon name={GROUP_ICONS[group]} />{group}</span>
              <svg aria-hidden viewBox="0 0 24 24" className={`h-6 w-6 text-slate-300 transition-transform motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
            <ul id={id} hidden={!expanded} className="nav-open mt-1 space-y-1 border-l border-white/10 pl-2 ml-4">
              {items.map((item) => {
                const active = isActive(item.href, pathname);
                return (
                  <li key={item.href}>
                    <Link href={item.href} aria-current={active ? "page" : undefined}
                      className={`nav-item flex min-h-12 items-center gap-3 rounded-xl py-2 pl-3 pr-3 text-base ${
                        active ? `${ACTIVE_BG} font-bold text-white ${CURRENT_BAR}` : `font-medium text-slate-300 ${HOVER}`
                      }`}>
                      <SidebarIcon name={item.icon} />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {/* Help is for everyone, so it sits on its own below the groups and is always showing. */}
      <div className="mt-3 border-t border-white/10 pt-3">
        <Link href="/help" aria-current={isActive("/help", pathname) ? "page" : undefined}
          className={`nav-item flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 text-base ${
            isActive("/help", pathname) ? `${ACTIVE_BG} font-bold text-white ${CURRENT_BAR}` : `font-medium text-slate-300 ${HOVER}`
          }`}>
          <SidebarIcon name="help" />
          Help
        </Link>
      </div>
    </>
  );
}
