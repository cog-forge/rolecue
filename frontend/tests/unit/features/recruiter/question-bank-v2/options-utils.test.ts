import { describe, expect, it } from "vitest";
import {
  customCount,
  findOption,
  humanizeKey,
  missingRequired,
  moveKey,
  optionName,
  pickable,
  systemTextKey,
  toggleIn,
} from "@/features/recruiter/question-bank-v2/utils/options";
import {
  listColumns,
  sameColumns,
  DEFAULT_COLUMNS,
  OPTIONAL_COLUMNS,
} from "@/features/recruiter/question-bank-v2/utils/columns";
import { selectableFields } from "@/features/recruiter/question-bank-v2/filters/ast";
import { option, optionSets } from "./fixtures";

describe("pickable", () => {
  const list = [
    option("difficulty", "easy", "Easy"),
    option("difficulty", "medium", "Medium", { hidden: true }),
    option("difficulty", "hard", "Hard", { hidden: true }),
  ];
  it("leaves hidden values out", () => {
    expect(pickable(list).map((o) => o.key)).toEqual(["easy"]);
  });
  it("keeps a hidden value a question still holds", () => {
    expect(pickable(list, ["hard"]).map((o) => o.key)).toEqual([
      "easy",
      "hard",
    ]);
  });
  it("ignores empty keep entries", () => {
    expect(pickable(list, [null, undefined, ""]).map((o) => o.key)).toEqual([
      "easy",
    ]);
  });
  it("keeps the configured order", () => {
    expect(pickable(list, ["hard", "medium"]).map((o) => o.key)).toEqual([
      "easy",
      "medium",
      "hard",
    ]);
  });
  it("handles an empty list", () => {
    expect(pickable([], ["x"])).toEqual([]);
  });
});

describe("findOption", () => {
  const list = optionSets().difficulty;
  it("finds by key", () => expect(findOption(list, "hard")?.name).toBe("Hard"));
  it("returns undefined for an unknown, empty or missing key", () => {
    expect(findOption(list, "insane")).toBeUndefined();
    expect(findOption(list, "")).toBeUndefined();
    expect(findOption(list, null)).toBeUndefined();
    expect(findOption(list, undefined)).toBeUndefined();
  });
});

describe("optionName", () => {
  const translate = (kind: string, key: string) =>
    kind === "difficulty" && key === "easy" ? "Dễ" : undefined;
  it("translates a built-in value that was not renamed", () => {
    expect(
      optionName(option("difficulty", "easy", "Easy"), "easy", translate),
    ).toBe("Dễ");
  });
  it("shows the typed name of a renamed built-in value", () => {
    expect(
      optionName(
        option("difficulty", "easy", "Beginner", { default_name: "Easy" }),
        "easy",
        translate,
      ),
    ).toBe("Beginner");
  });
  it("shows the name of a custom value even when its key looks built-in", () => {
    expect(
      optionName(
        option("difficulty", "easy", "Easy", { system: false }),
        "easy",
        translate,
      ),
    ).toBe("Easy");
  });
  it("falls back to the stored name when no translation exists", () => {
    expect(
      optionName(option("difficulty", "medium", "Medium"), "medium", translate),
    ).toBe("Medium");
  });
  it("works without a translator", () => {
    expect(optionName(option("difficulty", "easy", "Easy"), "easy")).toBe(
      "Easy",
    );
  });
  it("makes an unknown key readable instead of failing", () => {
    expect(optionName(undefined, "case_study")).toBe("Case study");
  });
  it("uses the default name of a level as its translation key", () => {
    const lvl = option("seniority", "0000-uuid", "mid", {
      default_name: "mid",
    });
    expect(systemTextKey(lvl)).toBe("mid");
    expect(systemTextKey(option("difficulty", "easy", "Easy"))).toBe("easy");
    expect(
      systemTextKey(option("seniority", "id", "Mid", { default_name: "Mid" })),
    ).toBe("mid");
  });
});

describe("humanizeKey", () => {
  it.each([
    ["case_study", "Case study"],
    ["x", "X"],
    ["", ""],
    ["a_b_c", "A b c"],
    ["__", "__"],
  ])("%s -> %s", (input, out) => expect(humanizeKey(input)).toBe(out));
});

describe("moveKey", () => {
  const keys = ["a", "b", "c", "d"];
  it("moves down and up", () => {
    expect(moveKey(keys, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveKey(keys, 3, 1)).toEqual(["a", "d", "b", "c"]);
  });
  it("returns the same order for a no-op or an out-of-range move", () => {
    expect(moveKey(keys, 1, 1)).toBe(keys);
    expect(moveKey(keys, -1, 2)).toBe(keys);
    expect(moveKey(keys, 0, 9)).toBe(keys);
    expect(moveKey(keys, 7, 0)).toBe(keys);
  });
  it("does not change its input", () => {
    moveKey(keys, 0, 3);
    expect(keys).toEqual(["a", "b", "c", "d"]);
  });
  it("handles one item and none", () => {
    expect(moveKey(["a"], 0, 0)).toEqual(["a"]);
    expect(moveKey([], 0, 0)).toEqual([]);
  });
});

describe("customCount", () => {
  it("counts only values the account added", () => {
    const list = [
      option("status", "draft", "Draft"),
      option("status", "qa", "QA", { system: false }),
      option("status", "blocked", "Blocked", { system: false }),
    ];
    expect(customCount(list)).toBe(2);
    expect(customCount([])).toBe(0);
  });
});

describe("missingRequired", () => {
  it("is empty when nothing is required", () => {
    expect(missingRequired([], {})).toEqual([]);
  });
  it("lists every required field that is empty", () => {
    expect(
      missingRequired(
        ["difficulty", "question_type", "level", "topic", "labels"],
        {},
      ),
    ).toEqual(["difficulty", "question_type", "level", "topic", "labels"]);
  });
  it("treats empty strings, null and an empty label list as missing", () => {
    expect(
      missingRequired(["difficulty", "topic", "labels", "level"], {
        difficulty: "",
        topic_id: null,
        labels: [],
        level_id: undefined,
      }),
    ).toEqual(["difficulty", "topic", "labels", "level"]);
  });
  it("passes when every required field has a value", () => {
    expect(
      missingRequired(
        ["difficulty", "labels", "topic", "level", "question_type"],
        {
          difficulty: "easy",
          labels: ["l1"],
          topic_id: "t1",
          level_id: "lv",
          question_type: "practical",
        },
      ),
    ).toEqual([]);
  });
  it("only reports the fields that are required", () => {
    expect(missingRequired(["topic"], { difficulty: "" })).toEqual(["topic"]);
  });
});

describe("toggleIn", () => {
  it("adds once and removes", () => {
    expect(toggleIn(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleIn(["a", "b"], "b", true)).toEqual(["a", "b"]);
    expect(toggleIn(["a", "b"], "a", false)).toEqual(["b"]);
    expect(toggleIn(["a"], "z", false)).toEqual(["a"]);
  });
});

describe("columns", () => {
  it("lists the saved columns in list order and ignores unknown ones", () => {
    expect(listColumns(["updated", "difficulty", "bogus", "key"])).toEqual([
      "key",
      "difficulty",
      "updated",
    ]);
    expect(listColumns([])).toEqual([]);
  });
  it("compares columns regardless of order", () => {
    expect(sameColumns(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameColumns(["a"], ["a", "b"])).toBe(false);
    expect(sameColumns([], [])).toBe(true);
  });
  it("only offers defaults that exist", () => {
    for (const c of DEFAULT_COLUMNS) expect(OPTIONAL_COLUMNS).toContain(c);
  });
});

describe("selectableFields", () => {
  const fields = [
    { key: "status", hidden: false },
    { key: "source", hidden: true },
    { key: "used", hidden: true },
    { key: "labels" },
  ];
  it("drops hidden fields", () => {
    expect(selectableFields(fields, {}).map((f) => f.key)).toEqual([
      "status",
      "labels",
    ]);
  });
  it("keeps a hidden field that an active rule still uses", () => {
    const filter = { and: [{ field: "source", op: "in", values: ["manual"] }] };
    expect(selectableFields(fields, filter).map((f) => f.key)).toEqual([
      "status",
      "source",
      "labels",
    ]);
  });
  it("handles no fields", () => {
    expect(selectableFields([], {})).toEqual([]);
  });
});
