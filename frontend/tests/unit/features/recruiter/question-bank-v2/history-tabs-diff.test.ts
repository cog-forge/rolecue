import { describe, expect, it } from "vitest";
import { diffCustomFields } from "@/features/recruiter/question-bank-v2/components/history-tabs";

describe("diffCustomFields", () => {
  it("reports only added, removed, and changed custom fields with friendly labels", () => {
    const oldVal = {
      interviewer_note: "Ask for a concrete example first.",
      reference: "https://roadmap.sh/backend",
      reviewed_on: "2026-12-01",
      skills: ["communication"],
      source: "past_interview",
      verified: true,
      weight: 1,
    };
    const newVal = {
      interviewer_note: "Ask for a concrete example first.",
      reference: "https://roadmap.sh/backend",
      skills: ["communication", "ownership"],
      source: "past_interview",
      verified: true,
      weight: 2,
    };

    const diffs = diffCustomFields(oldVal, newVal, {
      reviewed_on: "Reviewed on",
      skills: "Skills tested",
      weight: "Weight",
    });

    expect(diffs).toEqual([
      {
        kind: "removed",
        label: "Reviewed on",
        from: "2026-12-01",
        to: "—",
      },
      {
        kind: "changed",
        label: "Skills tested",
        from: "communication",
        to: "communication, ownership",
      },
      {
        kind: "changed",
        label: "Weight",
        from: "1",
        to: "2",
      },
    ]);
  });

  it("humanizes unknown keys when no custom field label is defined", () => {
    const diffs = diffCustomFields({}, { reviewed_on: "2026-12-28" });
    expect(diffs).toEqual([
      {
        kind: "added",
        label: "Reviewed on",
        from: "—",
        to: "2026-12-28",
      },
    ]);
  });
});
