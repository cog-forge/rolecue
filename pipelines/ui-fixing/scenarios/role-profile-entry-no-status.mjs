import { candidate, id } from "./_batch-1216.mjs";

const uid = id(2, "e");

export default {
  name: "role-profile-entry-no-status",
  path: "/role-profiles/new",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  async api(u, method) {
    if (u.pathname === "/role-profiles/uploads" && method === "POST") {
      return {
        uploadId: uid,
        request: {
          Method: "PUT",
          URL: "http://localhost:8080/fake-pdf-put",
          Headers: { "Content-Type": "application/pdf" },
          ExpiresAt: "2099-01-01T00:00:00Z",
        },
      };
    }
    if (u.pathname === "/fake-pdf-put" && method === "PUT") {
      return {};
    }
    if (u.pathname === `/role-profiles/uploads/${uid}/complete` && method === "POST") {
      await new Promise((r) => setTimeout(r, 8000));
      return { id: uid };
    }
  },
  async prepare(page) {
    await page.getByRole("tab", { name: /Upload PDF/i }).click();
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({
      name: "golang_backend_extraction_test.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
    });
    await page.getByRole("button", { name: /Analyze role/i }).click();
    await page.getByRole("button", { name: /Reading PDF/i }).waitFor({ timeout: 5000 });
  },
  selector: "main",
};
