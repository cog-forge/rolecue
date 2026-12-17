import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "./check-migrations.mjs";

const pair = (number, name) => [
  `${number}_${name}.up.sql`,
  `${number}_${name}.down.sql`,
];

test("accepts gaps and non-migration files", () => {
  const files = [...pair("000001", "a"), ...pair("000004", "b"), "seed.sql"];
  assert.deepEqual(check(files), []);
});

test("rejects a number used by two migrations", () => {
  const files = [...pair("000077", "a"), ...pair("000077", "b")];
  assert.match(check(files).join("\n"), /77 is used more than once/);
});

test("rejects a missing down migration", () => {
  assert.match(check(["000002_a.up.sql"]).join("\n"), /needs one \.up\.sql/);
});

test("rejects a new migration numbered at or below the base branch", () => {
  const base = [...pair("000001", "a"), ...pair("000005", "b")];
  const files = [...base, ...pair("000003", "late")];
  assert.equal(check(files, base).length, 2);
  assert.match(check(files, base)[0], /above 5/);
  assert.deepEqual(check([...base, ...pair("000006", "next")], base), []);
});

test("rejects renaming a migration the base branch already has", () => {
  const base = pair("000001", "a");
  assert.match(
    check(pair("000002", "a"), base).join("\n"),
    /removed or renamed/,
  );
});
