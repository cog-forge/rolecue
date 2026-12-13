import { expect, test } from "@playwright/test";
import {
  clarifyLine,
  mockLiveServer,
  silentWav,
} from "./fixtures/live-interview";
import { mockRoomPreview, roomId } from "./fixtures/room-preview-api";

// KAN-414: Clarify is its own button and command next to Repeat; the explanation is a caption under the
// question, never a transcript entry, and the question itself stays as it was.
const room = `/interviews/${roomId}/room`;
const questions = [
  { text: "Explain how you would design a rate limiter.", audio: silentWav() },
  { text: "How did you measure its latency?" },
];

test("the Candidate asks the interviewer to clarify the question", async ({
  page,
}) => {
  await mockRoomPreview(page, { live: false });
  const server = await mockLiveServer(page, { sessionId: roomId, questions });
  await page.goto(room);
  await expect(page.getByText("Question 1 of 2")).toBeVisible();
  const tap = page.getByRole("button", { name: "Play question" });
  if (await tap.isVisible()) await tap.click();
  await expect(page.getByText("Your turn to answer")).toBeVisible();

  await page.getByRole("button", { name: "Clarify the question" }).click();
  await expect(page.getByText(clarifyLine)).toBeVisible();
  await expect(page.getByText("Clarification", { exact: true })).toBeVisible();
  // It is not a turn: the transcript keeps the question alone and the progress does not move.
  const transcript = page.getByLabel("Live transcript");
  await expect(transcript).toContainText(questions[0].text);
  await expect(transcript).not.toContainText(clarifyLine);
  await expect(page.getByText("Question 1 of 2")).toBeVisible();

  const frames = server.frames[0];
  expect(frames.filter((frame) => frame.type === "clarify")).toHaveLength(1);
  expect(frames.filter((frame) => frame.type === "repeat")).toHaveLength(0);
  expect(frames.find((frame) => frame.type === "clarify")?.data).toEqual({
    position: 1,
  });

  // Repeat is a different button, and the answer still goes to the open question.
  await expect(
    page.getByRole("button", { name: "Repeat question" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Type instead" }).click();
  await page.getByLabel("Your answer").fill("A token bucket per caller.");
  await page.getByRole("button", { name: "Send answer" }).click();
  await expect(page.getByText("Question 2 of 2")).toBeVisible();
  // The caption belonged to question 1.
  await expect(page.getByText(clarifyLine)).toHaveCount(0);
});
