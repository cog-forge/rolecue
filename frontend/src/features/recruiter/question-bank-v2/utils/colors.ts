export const LABEL_COLORS = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

const CHIP: Record<LabelColor, string> = {
  gray: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  orange: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200",
  yellow: "bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-200",
  green: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
  teal: "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  purple: "bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200",
  pink: "bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200",
};

const DOT: Record<LabelColor, string> = {
  gray: "bg-slate-400",
  red: "bg-red-500",
  orange: "bg-orange-500",
  yellow: "bg-yellow-500",
  green: "bg-green-500",
  teal: "bg-teal-500",
  blue: "bg-blue-500",
  purple: "bg-purple-500",
  pink: "bg-pink-500",
};

export const chipClass = (c: string | undefined) => CHIP[(c as LabelColor) ?? "gray"] ?? CHIP.gray;
export const dotClass = (c: string | undefined) => DOT[(c as LabelColor) ?? "gray"] ?? DOT.gray;

export const STATUS_CLASS = {
  draft: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  ready: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  archived: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
} as const;

export const isHexColor = (c: string | undefined): c is string => !!c && /^#[0-9a-f]{6}$/i.test(c);

/** Inline style for a user-chosen hex colour: a soft tint of the colour as background, readable text in light and dark. */
export const chipStyle = (c: string | undefined) =>
  isHexColor(c)
    ? {
        backgroundColor: `color-mix(in srgb, ${c} 20%, transparent)`,
        color: `color-mix(in srgb, ${c} 55%, var(--foreground))`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 35%, transparent)`,
      }
    : undefined;

export const dotStyle = (c: string | undefined) => (isHexColor(c) ? { backgroundColor: c } : undefined);

/** Hex of a palette name, so the colour picker can start from the current colour. */
export const PALETTE_HEX: Record<LabelColor, string> = {
  gray: "#94a3b8",
  red: "#ef4444",
  orange: "#f97316",
  yellow: "#eab308",
  green: "#22c55e",
  teal: "#14b8a6",
  blue: "#3b82f6",
  purple: "#a855f7",
  pink: "#ec4899",
};
export const toHex = (c: string | undefined) => (isHexColor(c) ? c : (PALETTE_HEX[(c ?? "gray") as LabelColor] ?? PALETTE_HEX.gray));
