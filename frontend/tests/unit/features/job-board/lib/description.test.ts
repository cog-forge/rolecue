import { describe, expect, it } from "vitest";
import { describeJob } from "@/features/job-board/lib/description";

describe("describeJob", () => {
  it("finds the headings and lists of a pasted description", () => {
    expect(
      describeJob(
        "About the role\nYou build APIs.\nYou own them.\n\nRequirements\n- Java\n- Spring Boot and\n  Spring Data\n\nBenefits:\n• 13th month",
      ),
    ).toEqual([
      { kind: "text", text: "About the role\nYou build APIs.\nYou own them." },
      { kind: "heading", text: "Requirements" },
      { kind: "list", items: ["Java", "Spring Boot and Spring Data"] },
      { kind: "heading", text: "Benefits" },
      { kind: "list", items: ["13th month"] },
    ]);
  });

  it("leaves a sentence before a list as text", () => {
    expect(describeJob("You will work with many teams.\n1. Plan")).toEqual([
      { kind: "text", text: "You will work with many teams." },
      { kind: "list", items: ["Plan"] },
    ]);
  });

  it("keeps markup as words and copes with nothing", () => {
    expect(describeJob("<b>Hi</b> there.")).toEqual([
      { kind: "text", text: "<b>Hi</b> there." },
    ]);
    expect(describeJob("\n\n")).toEqual([]);
  });
});
