const segment = (value: string) => encodeURIComponent(value);
export const routes = {
  home: "/",
  pricing: "/pricing",
  login: "/login",
  register: "/register",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  twoFactor: "/two-factor",
  dashboard: "/dashboard",
  roadmaps: "/roadmaps",
  roleProfiles: {
    root: "/role-profiles",
    new: "/role-profiles/new",
    // Starts with the job description of a posting on the Job Board.
    newFromJob: (jobId: string) => `/role-profiles/new?job=${segment(jobId)}`,
    detail: (id: string) => `/role-profiles/${segment(id)}`,
    // Opened from the practice wizard: confirming returns to its interviewer step.
    detailForPractice: (id: string) =>
      `/role-profiles/${segment(id)}?from=practice`,
    roadmap: (id: string) => `/role-profiles/${segment(id)}/roadmap`,
  },
  marketplace: "/marketplace",
  avatarStudio: "/avatar-studio",
  avatarStudioNew: "/avatar-studio/new",
  avatarStudioUpload: "/avatar-studio/upload",
  avatarStudioPreview: (id: string) =>
    `/avatar-studio?avatar=${encodeURIComponent(id)}`,
  jobs: "/jobs",
  job: (id: string) => `/jobs/${segment(id)}`,
  applications: "/applications",
  application: (id: string) => `/applications/${segment(id)}`,
  afterEmailVerification: "/dashboard?auth=email-verified",
  verificationFailed: "/login?verification=failed",
  terms: "/terms",
  privacy: "/privacy",
  postingPolicy: "/posting-policy",
  history: "/history",
  billing: "/billing",
  profile: "/profile",
  settings: "/settings",
  interviews: {
    root: "/interviews",
    new: {
      jobDescription: "/interviews/new/job-description",
      skills: "/interviews/new/skills",
      setup: "/interviews/new/setup",
      interviewer: "/interviews/new/interviewer",
      preflight: "/interviews/new/preflight",
    },
    room: (id: string) => `/interviews/${segment(id)}/room`,
  },
  reports: { detail: (id: string) => `/reports/${segment(id)}` },
  recruiter: {
    questionBank: "/recruiter/question-bank",
    questionBankNew: "/recruiter/question-bank/new",
    questionBankSettings: "/recruiter/question-bank/settings",
    rubrics: "/recruiter/rubrics",
    dashboard: "/recruiter/dashboard",
    jobPostings: "/recruiter/job-postings",
    jobPostingNew: "/recruiter/job-postings/new",
    jobPosting: (id: string) => `/recruiter/job-postings/${segment(id)}`,
    jobPostingQuestions: (id: string) =>
      `/recruiter/job-postings/${segment(id)}/questions`,
    jobPostingApplications: (id: string) =>
      `/recruiter/job-postings/${segment(id)}/applications`,
    jobPostingInterviewResults: (id: string) =>
      `/recruiter/job-postings/${segment(id)}/interview-results`,
    jobPostingEvaluation: (id: string) =>
      `/recruiter/job-postings/${segment(id)}/evaluation`,
    interviewResults: "/recruiter/interview-results",
    interviewResult: (postingId: string, applicationId: string) =>
      `/recruiter/interview-results/${segment(postingId)}/${segment(applicationId)}`,
    applications: "/recruiter/applications",
    application: (postingId: string, applicationId: string) =>
      `/recruiter/job-postings/${segment(postingId)}/applications/${segment(applicationId)}`,
    billing: "/recruiter/billing",
  },
  admin: {
    marketplace: "/admin/marketplace",
    rubrics: "/admin/rubrics",
    dashboard: "/admin/dashboard",
    users: "/admin/users",
    interviews: "/admin/interviews",
    interview: (id: string) => `/admin/interviews/${segment(id)}`,
    accessAudit: "/admin/access-audit",
    limitRequests: "/admin/limit-requests",
    interviewGuidelines: "/admin/interview-guidelines",
    businessSettings: "/admin/business-settings",
    questionTaxonomy: "/admin/question-taxonomy",
    questionBankSetup: "/admin/question-bank",
    entitlements: "/admin/entitlements",
    voices: "/admin/voices",
    billing: "/admin/billing",
    jobPostings: "/admin/job-postings",
    jobPosting: (id: string) => `/admin/job-postings/${segment(id)}`,
    revenue: "/admin/revenue",
    aiCosts: "/admin/ai-costs",
  },
} as const;

// Shared source of truth for workspace path matching (client navigation + SSR inline theme script).
export const workspacePathPrefixes = [
  "/admin",
  "/recruiter",
  "/interviews",
  "/reports",
  routes.dashboard,
  routes.roleProfiles.root,
  routes.roadmaps,
  routes.avatarStudio,
  routes.marketplace,
  routes.jobs,
  routes.applications,
  routes.history,
  routes.billing,
  routes.profile,
  routes.settings,
] as const;

export function workspacePathRegexSource() {
  const segments = workspacePathPrefixes.map((prefix) =>
    prefix.replace(/^\//, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  return `^\\/(${segments.join("|")})(\\/|$)`;
}
