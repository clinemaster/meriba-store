/**
 * The one place that defines how the app looks in code: colours by meaning, button variants and sizes,
 * and the common labels. Pages and components import from here instead of writing class strings or words again.
 * The CSS behind the class names lives in app/globals.css.
 */

/** Button meaning -> CSS class (see globals.css). "secondary" is the everyday teal button. */
export const BUTTON_VARIANTS = {
  primary: "btn-primary",
  secondary: "btn-secondary",
  add: "btn-secondary btn-add",
  view: "btn-secondary btn-view",
  download: "btn-secondary btn-download",
  cancel: "btn-secondary btn-cancel",
  delete: "btn-secondary btn-delete",
  caution: "btn-secondary btn-caution",
  share: "btn-share",
  print: "btn-print",
  danger: "btn-danger",
} as const;
export type ButtonVariant = keyof typeof BUTTON_VARIANTS;

/** Size modifiers. "big" is the large dashboard tile; "compact" and "small" are for dense screens and rows. */
export const BUTTON_SIZES = { normal: "", compact: "btn-compact", small: "btn-sm", big: "btn-big" } as const;
export type ButtonSize = keyof typeof BUTTON_SIZES;

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "normal", extra = ""): string {
  return [BUTTON_VARIANTS[variant], BUTTON_SIZES[size], extra].filter(Boolean).join(" ");
}

/** Words used on buttons everywhere, so the same action is always called the same thing. */
export const LABELS = {
  serial: "S/No",
  cancel: "Cancel",
  close: "Close",
  goBack: "Go back",
  dismiss: "Dismiss",
  save: "Save",
  print: "Print",
  share: "Share",
  add: "Add",
  edit: "Edit",
  remove: "Remove",
  delete: "Delete",
  details: "Details",
  previous: "Previous",
  next: "Next",
  today: "Today",
  clear: "Clear",
} as const;

/** Colours by meaning for chosen/unchosen choice buttons: idle tint, and solid when chosen. Full class names so Tailwind keeps them. */
export type Tone = { idle: string; on: string };
export const TONES: Tone[] = [
  { idle: "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100", on: "border-emerald-800 bg-emerald-600 text-white" },
  { idle: "border-orange-300 bg-orange-50 text-orange-900 hover:bg-orange-100", on: "border-orange-800 bg-orange-600 text-white" },
  { idle: "border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100", on: "border-sky-800 bg-sky-600 text-white" },
  { idle: "border-violet-300 bg-violet-50 text-violet-900 hover:bg-violet-100", on: "border-violet-800 bg-violet-600 text-white" },
  { idle: "border-rose-300 bg-rose-50 text-rose-900 hover:bg-rose-100", on: "border-rose-800 bg-rose-600 text-white" },
  { idle: "border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100", on: "border-teal-800 bg-teal-600 text-white" },
  { idle: "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100", on: "border-amber-800 bg-amber-600 text-white" },
];

/** A stable number from a name, so the same name always gets the same colour. */
export function nameHash(name: string): number {
  let h = 0;
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

export function toneFor(name: string, chosen: boolean, fixed?: number): string {
  return TONES[fixed ?? nameHash(name) % TONES.length][chosen ? "on" : "idle"];
}

/** Dot colours in drop-down menus. */
export const MENU_DOTS = ["#64748b", "#a78bfa", "#60a5fa", "#34d399", "#fbbf24", "#f472b6", "#fb923c", "#2dd4bf"];
