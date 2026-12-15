import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../../../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

function sources(dir: string): string[] {
  return fs
    .readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap((e) => {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) return sources(rel);
      return /\.(tsx?)$/.test(e.name) && !/\.test\./.test(e.name) ? [rel] : [];
    });
}

describe("brand colours", () => {
  const css = read("src/app/globals.css");

  it("defines each brand colour once, paired with its text colour", () => {
    for (const v of [
      "primary",
      "primary-foreground",
      "secondary",
      "secondary-foreground",
    ]) {
      expect(
        css.match(new RegExp(`^\\s*--brand-${v}:`, "gm"))?.length ?? 0,
      ).toBeGreaterThanOrEqual(1);
    }
    expect(css).toMatch(/--brand-primary:\s*#2b59c3/i);
  });

  it("exposes them as Tailwind tokens and drives the workspace accent from the primary", () => {
    expect(css).toContain("--color-brand-primary: var(--brand-primary)");
    expect(css).toContain(
      "--color-brand-primary-foreground: var(--brand-primary-foreground)",
    );
    expect(css).toContain("--color-brand-secondary: var(--brand-secondary)");
    expect(css).toContain(
      "--color-brand-secondary-foreground: var(--brand-secondary-foreground)",
    );
    expect(css).toContain("--color-workspace-accent: var(--brand-primary)");
  });

  it("the primary and its text colour are readable together (WCAG AA)", () => {
    const hex = (name: string) =>
      css.match(new RegExp(`--brand-${name}:\\s*(#[0-9a-f]{6})`, "i"))![1];
    const lum = (h: string) => {
      const c = [1, 3, 5]
        .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    expect(
      ratio(hex("primary"), hex("primary-foreground")),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      ratio(hex("secondary"), hex("secondary-foreground")),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("the Question Bank screens use the tokens, not a hard-coded accent", () => {
    const offenders = sources("src/features/recruiter/question-bank-v2").filter(
      (f) => /violet-\d/.test(read(f)),
    );
    expect(offenders).toEqual([]);
  });
});
