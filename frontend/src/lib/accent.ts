// A stable hue per panel, so neighbouring dashboard panels are told apart at a glance (Grafana-style).
// gate-ignore: semantic panel hues (UI-RULES §1b)
const BARS = [
  "border-t-sky-500",
  "border-t-violet-500",
  "border-t-emerald-500",
  "border-t-amber-500",
  "border-t-rose-500",
  "border-t-cyan-500",
] as const;

export function accentBar(key: string) {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `border-t-4 ${BARS[hash % BARS.length]}`;
}
