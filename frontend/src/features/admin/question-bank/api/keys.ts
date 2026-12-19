export const adminQuestionBankKeys = {
  all: ["admin", "question-bank"] as const,
  entitlementDefinitions: () =>
    [...adminQuestionBankKeys.all, "entitlement-definitions"] as const,
  entitlementPlans: () =>
    [...adminQuestionBankKeys.all, "entitlement-plans"] as const,
  accountEntitlements: (userId: string) =>
    [...adminQuestionBankKeys.all, "account-entitlements", userId] as const,
  topics: () => [...adminQuestionBankKeys.all, "topics"] as const,
  frameworks: () => [...adminQuestionBankKeys.all, "frameworks"] as const,
};
