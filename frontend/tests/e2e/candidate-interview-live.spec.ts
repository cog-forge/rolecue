import { expect, test } from "@playwright/test";
import { cors } from "./fixtures/avatar-api";
import { answerInWriting, openConversation } from "./fixtures/room-actions";
import {
  mockLiveServer,
  nudgeLine,
  silentWav,
} from "./fixtures/live-interview";
import { mockRoomPreview, roomId } from "./fixtures/room-preview-api";

const room = `/interviews/${roomId}/room`;
const questions = [
  { text: "Tell me about a system you designed.", audio: silentWav() },
  { text: "How did you measure its latency?" },
  { text: "What would you change next time?" },
];

test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

function report(status: "pending" | "completed") {
  return {
    interview_id: roomId,
    type: "practice",
    status,
    overall_score: status === "completed" ? 74 : null,
    started_at: "2026-11-02T08:00:00Z",
    completed_at: "2026-11-02T08:20:00Z",
    summary: status === "completed" ? "Clear and structured." : null,
    scoring:
      status === "completed"
        ? {
            method: "rubric",
            outcome: "complete",
            withheld_reason: null,
            assigned_questions: 1,
            graded_questions: 1,
            weight_total: 1,
            decimals: 2,
          }
        : null,
    breakdown: null,
    questions: null,
    graded_questions: null,
  };
}

test("a practice interview runs over the live socket, survives a reconnect and opens the polled report", async ({
  page,
}) => {
  const calls = await mockRoomPreview(page, { live: false });
  const server = await mockLiveServer(page, {
    sessionId: roomId,
    questions,
    dropWhenListeningAt: 3,
    lowConfidenceOnFirstTake: true,
  });
  let reportReads = 0;
  await page.route(
    `http://localhost:8080/interviews/${roomId}/report`,
    (route) => {
      reportReads++;
      return route.fulfill({
        headers: cors,
        json: {
          success: true,
          data: report(reportReads < 2 ? "pending" : "completed"),
        },
      });
    },
  );
  // Mirror the autoplay policy deterministically: play() needs a real tap first. Direct navigation to
  // the room has none, so the room must offer its one-tap Play.
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    let gesture = false;
    addEventListener(
      "pointerdown",
      (event) => {
        if (event.isTrusted) gesture = true;
      },
      true,
    );
    HTMLMediaElement.prototype.play = function () {
      return gesture
        ? play.call(this)
        : Promise.reject(
            new DOMException("Autoplay blocked", "NotAllowedError"),
          );
    };
  });
  await page.goto(room);
  const stage = page.getByRole("region", {
    name: "Interview room",
    exact: true,
  });
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
  await expect(
    page.getByText(questions[0].text).filter({ visible: true }),
  ).toBeVisible();

  // Q1: audio turn, autoplay refused, one tap plays it; then a typed answer.
  await page.getByRole("button", { name: "Play question" }).click();
  await expect(page.getByText("Your turn to answer")).toBeVisible();
  await expect(stage).toHaveAttribute("data-performance-state", "listening");
  await answerInWriting(page, "I designed a rate limiter.");

  // Q2: text-only turn, recorded answer from the fake microphone.
  await expect(page.getByText("Question 2 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Answer by voice" }).first().click();
  await expect(
    page.getByRole("timer", { name: "Time left to answer" }),
  ).toContainText(/[23]:\d\d/);
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  // What was heard is a draft: the Candidate records it again, then confirms it.
  const heard = page.getByLabel("Your answer");
  const send = page.getByRole("button", { name: "Send", exact: true });
  await expect(heard).toHaveValue("Spoken answer from the e2e server.");
  await expect(heard).toHaveAccessibleDescription(/Some words may be wrong/);
  await expect(send).toBeEnabled();
  await page.getByRole("button", { name: "Record again" }).click();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  // The editor is hidden while recording: wait for it before looking for the hint.
  await expect(send).toBeEnabled();
  await expect(heard).toHaveAccessibleDescription("");
  // One wrong word is corrected right there.
  await heard.fill("Spoken answer from the edited server.");
  await send.click();
  await expect(heard).toBeHidden();
  expect(
    server.frames[0]
      .filter((frame) => frame.type === "answer.confirm")
      .map((frame) => frame.data),
  ).toEqual([
    { position: 2, take: 2, text: "Spoken answer from the edited server." },
  ]);
  const chunks = server.frames[0].filter(
    (frame) => frame.type === "answer.audio",
  );
  expect(chunks.length).toBeGreaterThan(0);
  expect(chunks[0].data).toMatchObject({
    position: 2,
    chunk: 0,
    mime_type: "audio/webm;codecs=opus",
  });
  expect(chunks.at(-1)?.data.final).toBe(true);
  // One id per recording: the first answer and the one recorded again.
  expect(new Set(chunks.map((frame) => frame.id)).size).toBe(2);

  // Q3: the server drops the socket while listening. The room reconnects, does not replay the turn,
  // and continues from the server's state.
  await expect(page.getByText("Question 3 of 3")).toBeVisible();
  await expect(page.getByText("Connection lost. Reconnecting…")).toBeVisible();
  await expect(page.getByText("Your turn to answer")).toBeVisible();
  expect(server.connections).toBe(2);
  // The turn is reported again with a fresh id: the server remembers the first one.
  const playedBefore = server.frames[0].filter(
    (frame) => frame.type === "turn.played" && frame.data.position === 3,
  );
  const playedAfter = server.frames[1].filter(
    (frame) => frame.type === "turn.played",
  );
  expect(playedAfter).toHaveLength(1);
  expect(playedAfter[0].id).not.toBe(playedBefore[0].id);
  await answerInWriting(page, "Shard the counters.");

  await expect(page.getByText("Interview complete")).toBeVisible();
  await expect(page).toHaveURL(`/reports/${roomId}`);
  await expect(
    page.getByText("We'll update this page automatically."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Overall score" }),
  ).toBeVisible({ timeout: 10000 });
  expect(server.completed).toBe(true);
  expect(calls.writes).toEqual([]);
});

test("a recruitment room shows the Candidate's own answers in the transcript", async ({
  page,
}) => {
  await mockRoomPreview(page, { recruitment: true, live: false });
  await mockLiveServer(page, {
    sessionId: roomId,
    sessionType: "recruitment",
    questions: [{ text: "Why this team?" }, { text: "Any questions?" }],
  });
  await page.goto(room);
  await expect(page.getByText("Recruitment room")).toBeVisible();
  await answerInWriting(page, "Because of the product.");
  await expect(page.getByText("Question 2 of 2")).toBeVisible();
  await openConversation(page);
  await expect(
    page.getByLabel("Live transcript").getByText("Because of the product."),
  ).toBeVisible();
  await expect(
    page.getByText("Your answers are shared with the recruiter only."),
  ).toBeVisible();
});

test("a follow-up keeps the core question's progress and is labelled", async ({
  page,
}) => {
  await mockRoomPreview(page, { live: false });
  const server = await mockLiveServer(page, {
    sessionId: roomId,
    questions: [
      {
        text: "How would you design a rate limiter?",
        followUp: "Which algorithm would you pick for bursty traffic?",
      },
      { text: "How do you test it?" },
    ],
  });
  await page.goto(room);
  const followUpLabel = page.getByTestId("follow-up-label");
  await expect(page.getByText("Question 1 of 2")).toBeVisible();
  await expect(followUpLabel).toHaveCount(0);
  await answerInWriting(page, "A token bucket per client.");

  // The follow-up is turn 2 of the conversation but still question 1 of 2.
  await expect(followUpLabel).toHaveText("Follow-up");
  await expect(page.getByText("Question 1 of 2")).toBeVisible();
  await expect(
    page
      .getByText("Which algorithm would you pick for bursty traffic?")
      .filter({ visible: true }),
  ).toBeVisible();
  await answerInWriting(page, "Token bucket, it allows bursts.");

  // The typed composer stays open between turns.
  await expect(page.getByText("Question 2 of 2")).toBeVisible();
  await expect(followUpLabel).toHaveCount(0);
  await answerInWriting(page, "Table-driven tests.");
  await expect(page.getByText("Interview complete")).toBeVisible();
  const answers = server.frames[0].filter(
    (frame) => frame.type === "answer.text",
  );
  expect(answers.map((frame) => frame.data.position)).toEqual([1, 2, 3]);
});

test("a reconnect restores the open follow-up before the next core question", async ({
  page,
}) => {
  await mockRoomPreview(page, { live: false });
  const server = await mockLiveServer(page, {
    sessionId: roomId,
    questions: [
      {
        text: "How would you design a rate limiter?",
        followUp: "Which algorithm would you pick for bursty traffic?",
      },
      { text: "How do you test it?" },
    ],
    dropWhenListeningAt: 2,
  });
  await page.goto(room);
  await answerInWriting(page, "A token bucket per client.");
  await expect(page.getByTestId("follow-up-label")).toHaveText("Follow-up");

  await expect.poll(() => server.connections).toBe(2);
  await expect(page.getByText("Question 1 of 2")).toBeVisible();
  await expect(page.getByTestId("follow-up-label")).toHaveText("Follow-up");
  await expect(
    page.getByText(/This question is still unanswered/),
  ).toBeVisible();
  await answerInWriting(page, "Use a token bucket for short bursts.");

  await expect(page.getByText("Question 2 of 2")).toBeVisible();
  await expect(page.getByTestId("follow-up-label")).toHaveCount(0);
  await answerInWriting(page, "Table-driven tests.");
  await expect(page.getByText("Interview complete")).toBeVisible();
  const answers = server.frames
    .flat()
    .filter((frame) => frame.type === "answer.text");
  expect(answers.map((frame) => frame.data)).toEqual([
    expect.objectContaining({
      position: 1,
      text: "A token bucket per client.",
    }),
    expect.objectContaining({
      position: 2,
      text: "Use a token bucket for short bursts.",
    }),
    expect.objectContaining({ position: 3, text: "Table-driven tests." }),
  ]);
});

test("an open follow-up keeps its recording across a connection drop", async ({
  page,
}) => {
  await mockRoomPreview(page, { live: false });
  const server = await mockLiveServer(page, {
    sessionId: roomId,
    questions: [
      {
        text: "How would you design a rate limiter?",
        followUp: "How would it handle bursts?",
      },
    ],
  });
  await page.goto(room);
  await answerInWriting(page, "A token bucket per client.");
  await expect(page.getByTestId("follow-up-label")).toHaveText("Follow-up");

  await page.getByRole("button", { name: "Answer by voice" }).first().click();
  const done = page.getByRole("button", { name: "Done", exact: true });
  await expect(done).toBeVisible();
  await server.dropConnection();
  await expect(
    page.getByText("Reconnected. You can continue your answer."),
  ).toBeVisible();
  await expect(done).toBeEnabled();
  await done.click();

  await expect(page.getByLabel("Your answer")).toHaveValue(/Spoken answer/);
  expect(server.connections).toBe(2);
  expect(
    server.frames[0].filter((frame) => frame.type === "answer.audio"),
  ).toHaveLength(0);
  const uploads = server.frames[1].filter(
    (frame) => frame.type === "answer.audio",
  );
  expect(uploads.at(-1)?.data).toMatchObject({ position: 2, final: true });
});

test("the Candidate holds the timer to think and is reassured after a long silence", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await mockRoomPreview(page, { live: false });
  const server = await mockLiveServer(page, {
    sessionId: roomId,
    questions: [{ text: questions[1].text }],
  });
  // The fake microphone beeps. The silence this test needs is a stream with no signal.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      return context.createMediaStreamDestination().stream;
    };
  });
  await page.goto(room);
  await page.getByRole("button", { name: "Enable microphone" }).click();
  const timer = page.getByRole("timer", { name: "Time left to answer" });
  await expect(timer).toBeVisible();

  await page.getByRole("button", { name: "Pause timer" }).click();
  const held = await timer.textContent();
  await page.waitForTimeout(2_000);
  await expect(timer).toHaveText(held ?? "");
  await expect(page.getByText("Timer paused. Take your time.")).toBeAttached();
  await page.getByRole("button", { name: "I'm ready" }).last().click();
  await expect(timer).not.toHaveText(held ?? "");

  await page.getByRole("button", { name: "Mute microphone" }).click();
  await expect(
    page.getByText("Your microphone is off. The timer is paused."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Unmute microphone" }).click();

  await expect(page.getByText(nudgeLine)).toBeVisible({ timeout: 25_000 });
  await expect(page.locator("#room-transcript")).not.toContainText(nudgeLine);
  await expect(timer).toBeVisible();
  expect(
    server.frames[0].filter((frame) => frame.type === "nudge"),
  ).toHaveLength(1);
});

for (const width of [1280, 390]) {
  test(`unopened microphone reminder at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await mockRoomPreview(page, { live: false });
    const server = await mockLiveServer(page, {
      sessionId: roomId,
      questions: [{ text: questions[1].text }],
    });
    await page.goto(room);
    const enable = page.getByRole("button", { name: "Enable microphone" });
    await expect(enable).toBeVisible();
    const line = page.getByText(
      "Please turn on your microphone when you're ready to answer.",
    );
    // Sample the room inside the three-second grace period.
    await page.waitForTimeout(1000);
    await expect(line).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("before.png") });
    await expect(line).toBeVisible({ timeout: 12000 });
    await page.screenshot({ path: info.outputPath("after.png") });
    await enable.click();
    await expect(line).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Mute microphone" }),
    ).toBeVisible();
    expect(
      server.frames.flat().filter((frame) => frame.data?.reason === "mic-off"),
    ).toHaveLength(1);
  });
}

// Reviewing has the most buttons. None may leave the bar, or the screen.
for (const width of [360, 390])
  test(`reviewing an answer fits a ${width}px phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await mockRoomPreview(page, { live: false });
    await mockLiveServer(page, {
      sessionId: roomId,
      questions: [{ text: questions[1].text }],
    });
    await page.goto(room);
    await page.getByRole("button", { name: "Answer by voice" }).first().click();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Send", exact: true }),
    ).toBeEnabled();
    const bar = page.getByRole("toolbar", { name: "Interview controls" });
    const outer = (await bar.boundingBox())!;
    const buttons = await bar.getByRole("button").all();
    expect(buttons).toHaveLength(9);
    const boxes = [];
    for (const button of buttons) {
      const box = (await button.boundingBox())!;
      // Two buttons on one spot would take each other's taps. A hovered button grows by a pixel.
      for (const other of boxes)
        expect(
          box.x >= other.x + other.width - 2 ||
            other.x >= box.x + box.width - 2 ||
            box.y >= other.y + other.height - 2 ||
            other.y >= box.y + box.height - 2,
        ).toBe(true);
      boxes.push(box);
      expect(box.x).toBeGreaterThanOrEqual(outer.x);
      expect(box.x + box.width).toBeLessThanOrEqual(outer.x + outer.width);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    expect(outer.x).toBeGreaterThanOrEqual(0);
    expect(outer.x + outer.width).toBeLessThanOrEqual(width);
  });
