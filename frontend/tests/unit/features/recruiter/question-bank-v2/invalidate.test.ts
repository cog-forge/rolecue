import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { invalidateQuestionBankCaches } from "@/features/recruiter/question-bank-v2/api/invalidate";
import { qbankKeys } from "@/features/recruiter/question-bank-v2/api/qbank2";
import { reusableBankKeys } from "@/features/recruiter/reusable-bank/api/reusable-bank";
import { rubricKeys } from "@/features/rubrics/api/rubrics";

const UID = "recruiter-1";
const OTHER_UID = "recruiter-2";
const QUESTION_ID = "q-123";
const RUBRIC_ID = "rub-456";

function seedQuery(qc: QueryClient, queryKey: readonly unknown[]) {
  qc.setQueryData(queryKey, { seeded: true });
}

function isInvalidated(qc: QueryClient, queryKey: readonly unknown[]) {
  return qc.getQueryState(queryKey)?.isInvalidated === true;
}

function seedAllQuestionBankQueries(qc: QueryClient) {
  const keys = {
    search: qbankKeys.search(UID, { filter: {}, page: { limit: 20 } }),
    sharedByRubric: qbankKeys.sharedByRubric(UID, RUBRIC_ID),
    options: qbankKeys.options(UID, "difficulty", {}, ""),
    optionSets: qbankKeys.optionSets(UID),
    labels: qbankKeys.labels(UID),
    entitlements: qbankKeys.entitlements(UID),
    fields: qbankKeys.fields(UID),
    customFields: qbankKeys.customFields(UID),
    prefs: qbankKeys.prefs(UID),
    detail: qbankKeys.detail(UID, QUESTION_ID),
    events: qbankKeys.events(UID, QUESTION_ID),
    versions: qbankKeys.versions(UID, QUESTION_ID),
    performance: qbankKeys.performance(UID, QUESTION_ID),
    reusableList: reusableBankKeys.list(UID, { status: "active" }),
    reusableTags: reusableBankKeys.tags(UID),
    reusableTopics: reusableBankKeys.topics(UID),
    reusableFrameworks: reusableBankKeys.frameworks(UID),
    otherUserSearch: qbankKeys.search(OTHER_UID, {
      filter: {},
      page: { limit: 20 },
    }),
    otherUserReusableList: reusableBankKeys.list(OTHER_UID, {
      status: "active",
    }),
  };

  for (const key of Object.values(keys)) {
    seedQuery(qc, key);
  }
  return keys;
}

describe("invalidateQuestionBankCaches", () => {
  it('invalidates only item-level caches for scope="items" and preserves static/metadata/performance keys', async () => {
    const qc = new QueryClient();
    const keys = seedAllQuestionBankQueries(qc);

    await invalidateQuestionBankCaches(qc, UID, "items");

    // Must be invalidated
    expect(isInvalidated(qc, keys.search)).toBe(true);
    expect(isInvalidated(qc, keys.sharedByRubric)).toBe(true);
    expect(isInvalidated(qc, keys.options)).toBe(true);
    expect(isInvalidated(qc, keys.optionSets)).toBe(true);
    expect(isInvalidated(qc, keys.labels)).toBe(true);
    expect(isInvalidated(qc, keys.entitlements)).toBe(true);
    expect(isInvalidated(qc, keys.reusableList)).toBe(true);
    expect(isInvalidated(qc, keys.reusableTags)).toBe(true);
    expect(isInvalidated(qc, keys.reusableTopics)).toBe(true);

    // Must NOT be invalidated
    expect(isInvalidated(qc, keys.events)).toBe(false);
    expect(isInvalidated(qc, keys.versions)).toBe(false);
    expect(isInvalidated(qc, keys.fields)).toBe(false);
    expect(isInvalidated(qc, keys.customFields)).toBe(false);
    expect(isInvalidated(qc, keys.prefs)).toBe(false);
    expect(isInvalidated(qc, keys.detail)).toBe(false);
    expect(isInvalidated(qc, keys.performance)).toBe(false);
    expect(isInvalidated(qc, keys.reusableFrameworks)).toBe(false);
    expect(isInvalidated(qc, keys.otherUserSearch)).toBe(false);
    expect(isInvalidated(qc, keys.otherUserReusableList)).toBe(false);
  });

  it('invalidates per-question events and versions for scope="items" when questionId is provided', async () => {
    const qc = new QueryClient();
    const keys = seedAllQuestionBankQueries(qc);

    await invalidateQuestionBankCaches(qc, UID, "items", {
      questionId: QUESTION_ID,
    });

    expect(isInvalidated(qc, keys.events)).toBe(true);
    expect(isInvalidated(qc, keys.versions)).toBe(true);
    expect(isInvalidated(qc, keys.performance)).toBe(false);
    expect(isInvalidated(qc, keys.reusableFrameworks)).toBe(false);
  });

  it('invalidates items + metadata/detail caches for scope="metadata" while preserving frameworks and performance', async () => {
    const qc = new QueryClient();
    const keys = seedAllQuestionBankQueries(qc);

    await invalidateQuestionBankCaches(qc, UID, "metadata");

    // Items + metadata invalidated
    expect(isInvalidated(qc, keys.search)).toBe(true);
    expect(isInvalidated(qc, keys.sharedByRubric)).toBe(true);
    expect(isInvalidated(qc, keys.options)).toBe(true);
    expect(isInvalidated(qc, keys.optionSets)).toBe(true);
    expect(isInvalidated(qc, keys.labels)).toBe(true);
    expect(isInvalidated(qc, keys.entitlements)).toBe(true);
    expect(isInvalidated(qc, keys.reusableList)).toBe(true);
    expect(isInvalidated(qc, keys.reusableTags)).toBe(true);
    expect(isInvalidated(qc, keys.reusableTopics)).toBe(true);
    expect(isInvalidated(qc, keys.fields)).toBe(true);
    expect(isInvalidated(qc, keys.customFields)).toBe(true);
    expect(isInvalidated(qc, keys.prefs)).toBe(true);
    expect(isInvalidated(qc, keys.detail)).toBe(true);

    // Preserved
    expect(isInvalidated(qc, keys.performance)).toBe(false);
    expect(isInvalidated(qc, keys.reusableFrameworks)).toBe(false);
    expect(isInvalidated(qc, keys.otherUserSearch)).toBe(false);
  });

  it('invalidates all qbankKeys and reusableBank list/tags/topics for scope="all" while preserving static frameworks', async () => {
    const qc = new QueryClient();
    const keys = seedAllQuestionBankQueries(qc);

    await invalidateQuestionBankCaches(qc, UID, "all");

    expect(isInvalidated(qc, keys.search)).toBe(true);
    expect(isInvalidated(qc, keys.sharedByRubric)).toBe(true);
    expect(isInvalidated(qc, keys.fields)).toBe(true);
    expect(isInvalidated(qc, keys.customFields)).toBe(true);
    expect(isInvalidated(qc, keys.prefs)).toBe(true);
    expect(isInvalidated(qc, keys.detail)).toBe(true);
    expect(isInvalidated(qc, keys.performance)).toBe(true);
    expect(isInvalidated(qc, keys.reusableList)).toBe(true);
    expect(isInvalidated(qc, keys.reusableTags)).toBe(true);
    expect(isInvalidated(qc, keys.reusableTopics)).toBe(true);

    // Static frameworks and other tenant remain untouched
    expect(isInvalidated(qc, keys.reusableFrameworks)).toBe(false);
    expect(isInvalidated(qc, keys.otherUserSearch)).toBe(false);
    expect(isInvalidated(qc, keys.otherUserReusableList)).toBe(false);
  });
});

describe("rubricKeys leaf separation", () => {
  it("keeps active and detail as distinct leaf keys under rubricKeys.all", async () => {
    const qc = new QueryClient();
    const activeKey = rubricKeys.active(UID);
    const detailKey = rubricKeys.detail(UID, RUBRIC_ID);

    seedQuery(qc, activeKey);
    seedQuery(qc, detailKey);

    await qc.invalidateQueries({ queryKey: detailKey });
    expect(isInvalidated(qc, detailKey)).toBe(true);
    expect(isInvalidated(qc, activeKey)).toBe(false);

    await qc.invalidateQueries({ queryKey: rubricKeys.all(UID) });
    expect(isInvalidated(qc, activeKey)).toBe(true);
  });
});
