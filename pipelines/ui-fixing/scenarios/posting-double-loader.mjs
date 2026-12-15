import { qbankApi } from "./_qbank.mjs";
// New posting, JD step: while requirements were being read the screen showed TWO loaders (a card above the button
// and the button itself).
const RAW =
  "Senior Backend Engineer. Build reliable services using Go, Docker and PostgreSQL. Required: proficient Docker and Go concurrency. Experience with REST APIs, caching, Linux and database performance. Work on production backend systems and design scalable APIs.";
export default {
  name: "posting-double-loader",
  path: "/recruiter/job-postings/new",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/job-postings/documents" && m === "POST")
      return { document_id: "77777777-7777-4777-8777-777777777777", raw_text: RAW };
    if (u.pathname === "/job-postings/extract") return new Promise(() => {}); // stays "reading"
    if (u.pathname === "/inventory/avatars" || u.pathname === "/voices")
      return { items: [], pagination: { limit: 100, offset: 0, total: 0 } };
    if (u.pathname.startsWith("/recruiter/question-bank")) return qbankApi(u, m, b);
  },
  async prepare(page) {
    await page.setInputFiles("input[type=file]", { name: "jd.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 fixture") });
    await page.getByRole("button", { name: "Suggest requirements" }).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Suggest requirements" }).click();
    await page.getByText("Reading requirements…").first().waitFor();
    await page.getByText("Text read from the PDF").scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
  },
};
