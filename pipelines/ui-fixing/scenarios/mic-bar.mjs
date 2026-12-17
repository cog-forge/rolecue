import { candidate } from "./_batch-1216.mjs";
export default {
  name: "mic-bar",
  path: "/interviews/new/preflight",
  viewport: { width: 1100, height: 900 },
  user: candidate,
  permissions: ["microphone"],
  launchArgs: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  api() {},
  async prepare(page) {
    await page.getByRole("button", { name: "Test microphone", exact: true }).click();
    await page.getByText("Microphone ready", { exact: true }).waitFor();
    await page.waitForTimeout(700);
  },
  selector: "div.space-y-2.rounded-xl:has([aria-label='Microphone input level'])",
};
