import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  findUnusedKeys,
  leafKeys,
  scanSource,
} from "@tests/helpers/catalog-usage";
import en from "@/lib/i18n/messages/en";
import vi_ from "@/lib/i18n/messages/vi";

// Keys that are only built at run time in a way the scanner cannot follow. Each entry needs the
// reason; prefer fixing the code so the key appears as a literal over adding one here.
const allowedUnused: { key: string; reason: string }[] = [
  {
    key: "qbank.usage.level.warning",
    reason:
      "chosen by the usage level at run time: t(`level.${level}`) in usage-banner",
  },
  {
    key: "qbank.usage.level.critical",
    reason:
      "chosen by the usage level at run time: t(`level.${level}`) in usage-banner",
  },
  {
    key: "qbank.optionNames.difficulty.easy",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.difficulty.medium",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.difficulty.hard",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.question_type.conceptual",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.question_type.practical",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.question_type.debugging",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.question_type.problem_solving",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.question_type.system_design",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.question_type.behavioral",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.archive_reason.outdated",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.archive_reason.too_easy",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.archive_reason.leaked",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.archive_reason.duplicate",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.seniority.intern",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.seniority.junior",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.seniority.mid",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.seniority.senior",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.optionNames.seniority.lead",
    reason:
      "looked up by the option kind and key of the account's own lists (tName.has at run time)",
  },
  {
    key: "qbank.history.events.fields.expected_answer",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.rubric_id",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.difficulty",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.question_type",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.level_id",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.topic_id",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.status_key",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.answer_time_seconds",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.follow_up_probes",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.red_flags",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.history.events.fields.custom_fields",
    reason:
      "chosen by the stored field name of an activity event (t.has at run time)",
  },
  {
    key: "qbank.usage.source.override",
    reason: "chosen by the entitlement source returned by the server",
  },
  {
    key: "qbank.usage.source.account_config",
    reason: "chosen by the entitlement source returned by the server",
  },
  {
    key: "qbank.usage.source.system",
    reason: "chosen by the entitlement source returned by the server",
  },
  {
    key: "qbank.usage.source.fallback",
    reason: "chosen by the entitlement source returned by the server",
  },
  {
    key: "qbank.filters.numberOps.gt",
    reason: "chosen by the operator the field supports",
  },
  {
    key: "qbank.filters.numberOps.gte",
    reason: "chosen by the operator the field supports",
  },
  {
    key: "qbank.filters.numberOps.lt",
    reason: "chosen by the operator the field supports",
  },
  {
    key: "qbank.filters.numberOps.lte",
    reason: "chosen by the operator the field supports",
  },
  {
    key: "qbank.filters.opLabel.all",
    reason: "chosen by the operator the field supports",
  },
  {
    key: "qbank.filters.opLabel.not_in",
    reason: "chosen by the operator the field supports",
  },
  {
    key: "qbank.history.linkTypes.incoming.variant_of",
    reason: "chosen by the link type returned by the server",
  },
  {
    key: "qbank.history.linkTypes.incoming.follow_up_of",
    reason: "chosen by the link type returned by the server",
  },
  {
    key: "qbank.history.linkTypes.incoming.duplicates",
    reason: "chosen by the link type returned by the server",
  },
  {
    key: "qbank.history.linkTypes.incoming.replaces",
    reason: "chosen by the link type returned by the server",
  },
];

const srcRoot = join(process.cwd(), "src");
const catalogDir = join("src", "lib", "i18n", "messages");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name) ? [path] : [];
  });
}

const scans = sourceFiles(srcRoot)
  .filter((file) => !relative(process.cwd(), file).startsWith(catalogDir))
  .map((file) => scanSource(file, readFileSync(file, "utf8")));

describe("catalog usage", () => {
  it("has no English key that no source file refers to", () => {
    const allowed = new Set(allowedUnused.map(({ key }) => key));
    const unused = findUnusedKeys(leafKeys(en), scans).filter(
      (key) => !allowed.has(key),
    );
    expect(unused).toEqual([]);
  });

  it("has no Vietnamese key that no source file refers to", () => {
    const allowed = new Set(allowedUnused.map(({ key }) => key));
    const unused = findUnusedKeys(leafKeys(vi_), scans).filter(
      (key) => !allowed.has(key),
    );
    expect(unused).toEqual([]);
  });

  it("does not allow a key that is already used or does not exist", () => {
    const keys = new Set(leafKeys(en));
    const unused = new Set(findUnusedKeys([...keys], scans));
    for (const { key, reason } of allowedUnused) {
      expect(reason).not.toBe("");
      expect(keys.has(key), `${key} is not in the catalog`).toBe(true);
      expect(unused.has(key), `${key} is used, drop the allowlist entry`).toBe(
        true,
      );
    }
  });
});

describe("scanSource", () => {
  const unusedAmong = (keys: string[], source: string) =>
    findUnusedKeys(keys, [scanSource("file.tsx", source)]);

  it("counts a literal key on a translator bound to a namespace", () => {
    const source = `
      const t = useTranslations("area.screen");
      export const a = t("title");
      export const b = t.rich("body", {});
    `;
    expect(
      unusedAmong(
        ["area.screen.title", "area.screen.body", "area.screen.other"],
        source,
      ),
    ).toEqual(["area.screen.other"]);
  });

  it("follows getTranslations, awaited and with an options object", () => {
    const source = `
      const a = await getTranslations("one");
      const b = await getTranslations({ locale, namespace: "two.deep" });
      a("x"); b("y");
    `;
    expect(unusedAmong(["one.x", "two.deep.y", "two.deep.z"], source)).toEqual([
      "two.deep.z",
    ]);
  });

  it("counts every key under a template-literal head", () => {
    const source = `
      const t = useTranslations("area");
      export const label = (s: string) => t(\`status.\${s}\`);
    `;
    expect(
      unusedAmong(
        ["area.status.open", "area.status.closed", "area.other.open"],
        source,
      ),
    ).toEqual(["area.other.open"]);
  });

  it("counts a literal held in a map when the translator is called by another file's code", () => {
    const source = `
      const items = [{ label: "home" }, { label: "billing" }];
      const t = useTranslations("nav");
      export const heading = t("title");
    `;
    expect(
      unusedAmong(["nav.home", "nav.billing", "nav.title", "nav.gone"], source),
    ).toEqual(["nav.gone"]);
  });

  it("counts a key passed to a translator received as a parameter", () => {
    const source = `
      export function message(t: Translator, code: string) {
        return t("emailRequired") ?? t(\`api.\${code}\`);
      }
    `;
    expect(
      unusedAmong(
        ["validation.emailRequired", "errors.api.NOT_FOUND", "errors.gone"],
        source,
      ),
    ).toEqual(["errors.gone"]);
  });

  it("uses the namespace in a translator type for helpers", () => {
    const source = `
      type T = ReturnType<typeof useTranslations<"area.errors">>;
      export const pick = (t: T, code: "A" | "B") => t(code === "A" ? "A" : "B");
    `;
    expect(
      unusedAmong(["area.errors.A", "area.errors.B", "area.c"], source),
    ).toEqual(["area.c"]);
  });

  it("counts a group named by its full path", () => {
    expect(
      unusedAmong(
        ["common.format.timeLeft.hours", "common.format.x"],
        `
        const group = "common.format.timeLeft";
      `,
      ),
    ).toEqual(["common.format.x"]);
  });

  it("does not count a key that appears only in an unrelated string", () => {
    const source = `
      const t = useTranslations("area");
      export const css = "flex gap-2";
      export const a = t("used");
    `;
    expect(unusedAmong(["area.used", "area.unused"], source)).toEqual([
      "area.unused",
    ]);
  });
});

describe("scanSource with opaque arguments", () => {
  it("treats the keys directly under a namespace as used when the key is a variable", () => {
    const source = `
      const t = useTranslations("area.status");
      export const label = (status: Status) => t(status);
    `;
    expect(
      findUnusedKeys(
        [
          "area.status.open",
          "area.status.closed",
          "area.status.deep.x",
          "area.other",
        ],
        [scanSource("file.tsx", source)],
      ),
    ).toEqual(["area.status.deep.x", "area.other"]);
  });

  it("reads both branches of a conditional key", () => {
    const source = `
      const t = useTranslations("area");
      export const label = (on: boolean) => t(on ? "yes" : "no");
    `;
    expect(
      findUnusedKeys(
        ["area.yes", "area.no", "area.maybe"],
        [scanSource("f.tsx", source)],
      ),
    ).toEqual(["area.maybe"]);
  });
});
