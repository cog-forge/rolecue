// Admin views a voice profile's details panel, which now includes the VoicePreviewButton.
const voiceId = "77777777-7777-4777-8777-777777777777";

export default {
  name: "d1229-144-admin-voice-preview",
  path: "/admin/voices",
  viewport: { width: 1280, height: 900 },
  user: { role: "admin", full_name: "Ada Admin", email: "admin@example.com" },
  api(u) {
    if (u.pathname === "/admin/voices")
      return {
        items: [
          {
            id: voiceId,
            name: "Aria",
            gender: "female",
            locale: "en-US",
            provider: "azure",
            provider_voice_id: "en-US-AriaNeural",
            is_active: true,
            in_use: false,
            job_posting_count: 0,
            interview_count: 0,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
        ],
        pagination: { limit: 50, offset: 0, total: 1 },
      };
  },
  async prepare(page) {
    await page.getByText("Aria").first().click();
    await page.waitForTimeout(400);
  },
  selector: "main",
};
