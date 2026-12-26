import { expect, it } from "vitest";
import { ticketSessions } from "@/features/marketing/lib/ticket";

it("counts the sessions the smallest pack pays for", () => {
  expect(ticketSessions(5)).toEqual({ sessions: 4, stubs: 4 });
  expect(ticketSessions(7)).toEqual({ sessions: 2, stubs: 2 });
});

it("shows no more stubs than the ticket has room for", () => {
  expect(ticketSessions(1)).toEqual({ sessions: 20, stubs: 6 });
});

it("prints no number of sessions while practice is free", () => {
  expect(ticketSessions(0)).toEqual({ sessions: 0, stubs: 0 });
});
