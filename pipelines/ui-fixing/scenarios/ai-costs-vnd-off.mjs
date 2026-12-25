import base from "./admin-ai-costs.mjs";
// No exchange rate recorded: VND could only ever say "not available", yet the switch looked usable.
export default {
  ...base, name: "ai-costs-vnd-off", viewport: { width: 1280, height: 560 },
  api(u) {
    const r = base.api(u);
    if (u.pathname.endsWith("/summary")) return { ...r, fx: null, total_vnd: null, reconciled: null };
    return r;
  },
  selector: "main",
};
