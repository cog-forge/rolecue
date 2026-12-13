import { describe, expect, it } from "vitest";
import {
  levelChoices,
  levelLabel,
} from "@/features/recruiter/job-postings/utils/levels";
import type { BankOption } from "@/features/recruiter/question-bank-v2/api/types";

const tp = Object.assign(
  (k: string) =>
    ({ "level.mid": "Mid-level", "level.senior": "Senior" })[k] ?? k,
  {
    has: (k: string) =>
      [
        "level.mid",
        "level.senior",
        "level.intern",
        "level.junior",
        "level.lead",
      ].includes(k),
  },
);

const opt = (over: Partial<BankOption>): BankOption => ({
  kind: "seniority",
  key: "k",
  name: "Mid",
  default_name: "mid",
  color: "gray",
  default_color: "gray",
  description: null,
  position: 0,
  system: true,
  hidden: false,
  customized: false,
  usage: 0,
  ...over,
});
const nameOf = (o: BankOption) => o.name;

describe("levelLabel", () => {
  it("translates a built-in level and shows a custom one as written", () => {
    expect(levelLabel(tp, "mid")).toBe("Mid-level");
    expect(levelLabel(tp, "Expert")).toBe("Expert");
  });
});

describe("levelChoices", () => {
  const list = [
    opt({ key: "a", name: "Junior", default_name: "junior", position: 1 }),
    opt({ key: "b", name: "Mid", default_name: "mid", position: 2 }),
    opt({
      key: "c",
      name: "Expert",
      default_name: "Expert",
      system: false,
      position: 3,
    }),
  ];

  it("offers built-in and custom levels with their account names, in order", () => {
    expect(levelChoices(list, nameOf, tp)).toEqual([
      { value: "junior", label: "Junior" },
      { value: "mid", label: "Mid" },
      { value: "Expert", label: "Expert" },
    ]);
  });

  it("a renamed built-in keeps the value the server knows", () => {
    const renamed = [opt({ key: "b", name: "Regular", default_name: "mid" })];
    expect(levelChoices(renamed, nameOf, tp)).toEqual([
      { value: "mid", label: "Regular" },
    ]);
  });

  it("hides a level this account hid, but keeps it while the posting uses it", () => {
    const hidden = [
      ...list.slice(0, 2),
      opt({
        key: "d",
        name: "Senior",
        default_name: "senior",
        hidden: true,
        position: 4,
      }),
    ];
    expect(levelChoices(hidden, nameOf, tp).map((c) => c.value)).toEqual([
      "junior",
      "mid",
    ]);
    expect(
      levelChoices(hidden, nameOf, tp, "senior").map((c) => c.value),
    ).toContain("senior");
  });

  it("offers the built-in levels while the account lists are not loaded", () => {
    expect(levelChoices([], nameOf, tp).map((c) => c.value)).toEqual([
      "intern",
      "junior",
      "mid",
      "senior",
      "lead",
    ]);
  });

  it("keeps a posting's current level even when it is not in the list", () => {
    expect(levelChoices(list, nameOf, tp, "Retired").at(-1)).toEqual({
      value: "Retired",
      label: "Retired",
    });
  });
});
