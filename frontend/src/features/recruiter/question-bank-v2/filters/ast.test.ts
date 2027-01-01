import { describe, expect, it } from "vitest";
import {
  clausesOf,
  countClauses,
  decodeAst,
  dropEmptyRules,
  encodeAst,
  getClause,
  isBasic,
  removeClause,
  setClause,
} from "./ast";

describe("filter AST (QB2-F02)", () => {
  it("sets, replaces and removes one clause per field", () => {
    let f = setClause({}, { field: "difficulty", op: "in", values: ["hard"] });
    f = setClause(f, { field: "labels", op: "in", values: ["a", "b"] });
    f = setClause(f, {
      field: "difficulty",
      op: "in",
      values: ["easy", "hard"],
    });
    expect(clausesOf(f)).toHaveLength(2);
    expect(getClause(f, "difficulty")?.values).toEqual(["easy", "hard"]);
    expect(countClauses(removeClause(f, "labels"))).toBe(1);
  });

  it("drops a clause when its values are cleared, but keeps value-less operators", () => {
    const f = setClause({}, { field: "labels", op: "in", values: ["a"] });
    expect(
      clausesOf(setClause(f, { field: "labels", op: "in", values: [] })),
    ).toHaveLength(0);
    expect(
      clausesOf(setClause({}, { field: "labels", op: "empty", values: [] })),
    ).toHaveLength(1);
  });

  it("round-trips through the URL encoding, including non-ASCII values", () => {
    const f = setClause(
      {},
      { field: "labels", op: "in", values: ["đồng-thời", "go"] },
    );
    expect(decodeAst(encodeAst(f))).toEqual(f);
    expect(decodeAst("not-base64!!")).toEqual({});
    expect(encodeAst({})).toBe("");
  });

  it("treats OR / NOT / nesting as advanced and never flattens it", () => {
    const advanced = {
      or: [
        { field: "difficulty", op: "in", values: ["hard"] },
        { field: "labels", op: "empty" },
      ],
    };
    expect(isBasic(advanced)).toBe(false);
    expect(clausesOf(advanced)).toEqual([]);
    expect(countClauses(advanced)).toBe(2);
  });
});

describe("dropEmptyRules", () => {
  it("drops a rule without a value and keeps value-less operators", () => {
    expect(
      dropEmptyRules({
        or: [
          { field: "labels", op: "in", values: [] },
          { field: "difficulty", op: "empty" },
        ],
      }),
    ).toEqual({ or: [{ field: "difficulty", op: "empty" }] });
    expect(
      dropEmptyRules({ and: [{ field: "labels", op: "in", values: [] }] }),
    ).toEqual({});
  });
});
