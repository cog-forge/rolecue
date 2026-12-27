import { describe, expect, it } from "vitest";
import {
  focusedSkills,
  isFocused,
  toggleFocus,
} from "@/features/role-profile/lib/focus-note";

describe("the focus line of the note", () => {
  it("adds and removes skills without touching the rest", () => {
    const note = "Use real incidents.";
    const one = toggleFocus(note, "Java", "Focus on:");
    expect(one).toBe("Focus on: Java\nUse real incidents.");
    const two = toggleFocus(one, "C#", "Focus on:");
    expect(focusedSkills(two)).toEqual(["Java", "C#"]);
    expect(toggleFocus(two, "Java", "Focus on:")).toBe(
      "Focus on: C#\nUse real incidents.",
    );
    expect(toggleFocus(one, "Java", "Focus on:")).toBe(note);
  });

  it("reads a line written in the other language", () => {
    expect(isFocused("Tập trung vào: Go, SQL", "go")).toBe(true);
    expect(toggleFocus("Focus on: Go", "SQL", "Tập trung vào:")).toBe(
      "Tập trung vào: Go, SQL",
    );
  });

  it("takes a name with a dollar sign as it is", () => {
    expect(toggleFocus("Focus on: Go", "$& tools", "Focus on:")).toBe(
      "Focus on: Go, $& tools",
    );
  });
});
