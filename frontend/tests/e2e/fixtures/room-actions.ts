import type { Page } from "@playwright/test";

/** Typing is behind "More" (spec/SPEC-interview-room-refresh.md). */
export async function typeInstead(page: Page) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Type instead" }).click();
}
/** Opens the editor when it is not open from the question before. */
export async function answerInWriting(page: Page, text: string) {
  const field = page.getByLabel("Your answer");
  if (!(await field.isVisible())) await typeInstead(page);
  await field.fill(text);
  await page.getByRole("button", { name: "Send answer" }).click();
}
/** Shows the conversation so far, next to the interviewer. */
export async function openConversation(page: Page) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("switch", { name: "Conversation" }).click();
  await page.keyboard.press("Escape");
}
/** Clicks one of the question-help toolbar actions (Repeat / Explain / Skip). */
export async function askForHelp(page: Page, action: string) {
  await page.getByRole("button", { name: action }).click();
}
