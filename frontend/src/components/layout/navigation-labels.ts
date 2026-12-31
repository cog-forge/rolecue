import { useTranslations } from "next-intl";

import type { NavigationGroup } from "@/config/navigation";

// Item names are stable in the config; the catalog supplies what people read.
const itemKeys = {
  "Question Bank": "questionBank",
  "My Questions": "myQuestions",
  "New Question": "newQuestion",
  "Question Bank Settings": "questionBankManage",
  "Scoring Guides": "scoringRubrics",
  "Interview Documents": "interviewDocuments",
  "Scoring rubrics": "scoringRubrics",
  "Avatar Marketplace": "marketplace",
  "Marketplace Review": "marketplaceReview",
  Dashboard: "dashboard",
  Interviews: "interviews",
  "Role Profiles": "roleProfiles",
  "Learning Roadmaps": "roadmaps",
  "Interview History": "interviewHistory",
  "Personal Avatar Studio": "avatarStudio",
  "Job Board": "jobBoard",
  "My Applications": "myApplications",
  Transactions: "transactions",
  Postings: "postings",
  Candidates: "candidates",
  Library: "library",
  "My Job Postings": "myJobPostings",
  "Received Applications": "receivedApplications",
  "Interview Results": "interviewResults",
  Accounts: "accounts",
  "Job Posting Moderation": "jobPostingModeration",
  "Interview Sessions": "interviewSessions",
  "Access Audit": "accessAudit",
  "Limit Requests": "limitRequests",
  "Voice Profiles": "voiceProfiles",
  "Interview Guidelines": "interviewGuidelines",
  "Business Settings": "businessSettings",
  "Question Taxonomy": "questionTaxonomy",
  "Question Bank Setup": "questionBankSetup",
  "Plans & Limits": "plansLimits",
  "Payment Transactions": "paymentTransactions",
  "Revenue Reports": "revenueReports",
  "AI Costs": "aiCosts",
} as const;

function isItem(label: string): label is keyof typeof itemKeys {
  return Object.hasOwn(itemKeys, label);
}

export function useNavigationLabels() {
  const t = useTranslations("common.shell.nav");
  const tShell = useTranslations("common.shell");
  return {
    group: (id: NavigationGroup["id"]) => t(`groups.${id}`),
    item: (label: string) => {
      if (label === "Your Profile") return tShell("pageProfile");
      if (label === "Account Security") return tShell("pageSecurity");
      return isItem(label) ? t(`items.${itemKeys[label]}`) : label;
    },
  };
}

export type ShellRole = "candidate" | "recruiter" | "admin";

// "Administrator" is the English name of the admin role.
export function useRoleLabel() {
  const t = useTranslations("common.shell.roles");
  return (role: ShellRole) => t(role);
}
