import { dashboard } from "./_dashboard.mjs";
export default { ...dashboard, name: "spoken-time", viewport: { width: 1280, height: 900 }, selector: "section:has-text('Account Usage')" };
