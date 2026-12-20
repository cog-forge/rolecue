import { api, postingId } from "./_admin-posting.mjs";
export default { name: "admin-posting-review", path: `/admin/job-postings/${postingId}`, viewport: { width: 1280, height: 1600 }, user: { role: "admin", full_name: "Admin" }, api, selector: "main", wait: 4000 };
