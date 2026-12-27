import { describe, expect, it } from "vitest";
import { markEvidence } from "@/features/role-profile/lib/evidence";

const marked = (
  text: string,
  requirements: Parameters<typeof markEvidence>[1],
) =>
  markEvidence(text, requirements).filter(
    (piece) => piece.names.length || piece.evidence.length,
  );

describe("markEvidence", () => {
  it("marks the quote and the name inside it, and keeps every character", () => {
    const text = "We need:\n- Services in Go every day\n- Docker";
    const requirements = [
      { name: "Go", evidenceText: "Services in Go every day" },
      { name: "Docker", evidenceText: null },
    ];
    expect(
      markEvidence(text, requirements)
        .map((piece) => piece.text)
        .join(""),
    ).toBe(text);
    expect(marked(text, requirements)).toEqual([
      { text: "Services in ", evidence: [0], names: [] },
      { text: "Go", evidence: [0], names: [0] },
      { text: " every day", evidence: [0], names: [] },
      { text: "Docker", evidence: [], names: [1] },
    ]);
  });

  it("finds a quote that the job description breaks over two lines", () => {
    expect(
      marked("Experience with\n  Spring Data", [
        { name: "JPA", evidenceText: "experience with Spring Data" },
      ]),
    ).toEqual([
      { text: "Experience with\n  Spring Data", evidence: [0], names: [] },
    ]);
  });

  it("marks whole names only", () => {
    const names = (text: string, name: string) =>
      marked(text, [{ name, evidenceText: null }]).length;
    expect(names("JavaScript only", "Java")).toBe(0);
    expect(names("C# and C++", "C")).toBe(0);
    expect(names("C# and C++", "C#")).toBe(1);
    expect(names("Tiếng Việtnam", "Việt")).toBe(0);
    expect(names("Anything", "")).toBe(0);
  });
});
