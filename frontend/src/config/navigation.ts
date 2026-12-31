import {
  ChartGantt,
  ChartPie,
  Compass,
  Ellipsis,
  FolderInput,
  FolderTree,
  Gavel,
  IdCard,
  MessageSquare,
  ScanFace,
  Workflow,
  Store,
  LayoutDashboard,
  FileText,
  History,
  UserRound,
  BriefcaseBusiness,
  ClipboardList,
  CreditCard,
  UsersRound,
  Settings2,
  ShieldCheck,
  Mic,
  AudioLines,
  ChartNoAxesCombined,
  Wallet,
  Inbox,
  ScrollText,
  Library,
  Wrench,
  Gauge,
  SlidersHorizontal,
  ListChecks,
  type LucideIcon,
} from "lucide-react";
import type { ProductRole } from "./permissions";
import { routes, workspacePathPrefixes } from "./routes";
export const publicNavigation = [
  { label: "Home", href: routes.home },
  { label: "Pricing", href: routes.pricing },
  { label: "Log in", href: routes.login },
];
export interface NavigationItem {
  label: string;
  href: string;
  icon: LucideIcon;
  match?: readonly string[];
  keywords?: readonly string[];
}
export interface NavigationGroup {
  id:
    | "practice"
    | "career"
    | "avatar"
    | "other"
    | "recruitment"
    | "questionBank"
    | "governance"
    | "operations"
    | "finance";
  icon: LucideIcon;
  items: readonly NavigationItem[];
}

interface WorkspaceNavigation {
  overview: NavigationItem;
  groups: readonly NavigationGroup[];
}

const avatarNavigation: NavigationGroup = {
  id: "avatar",
  icon: ScanFace,
  items: [
    {
      label: "Personal Avatar Studio",
      href: routes.avatarStudio,
      icon: UserRound,
    },
    { label: "Avatar Marketplace", href: routes.marketplace, icon: Store },
  ],
};

export const workspaceNavigation: Record<ProductRole, WorkspaceNavigation> = {
  candidate: {
    overview: {
      label: "Dashboard",
      href: routes.dashboard,
      icon: LayoutDashboard,
    },
    groups: [
      {
        id: "practice",
        icon: MessageSquare,
        items: [
          { label: "Interviews", href: routes.interviews.root, icon: Mic },
          {
            label: "Role Profiles",
            href: routes.roleProfiles.root,
            icon: FileText,
          },
          {
            label: "Learning Roadmaps",
            href: routes.roadmaps,
            icon: ChartGantt,
          },
          {
            label: "Interview History",
            href: routes.history,
            icon: History,
            match: [routes.history, "/reports"],
          },
        ],
      },
      {
        id: "career",
        icon: Compass,
        items: [
          { label: "Job Board", href: routes.jobs, icon: BriefcaseBusiness },
          {
            label: "My Applications",
            href: routes.applications,
            icon: ClipboardList,
          },
        ],
      },
      avatarNavigation,
      {
        id: "other",
        icon: Ellipsis,
        items: [{ label: "Transactions", href: routes.billing, icon: Wallet }],
      },
    ],
  },
  recruiter: {
    overview: {
      label: "Dashboard",
      href: routes.recruiter.dashboard,
      icon: LayoutDashboard,
    },
    groups: [
      {
        id: "recruitment",
        icon: IdCard,
        items: [
          {
            label: "Postings",
            href: routes.recruiter.jobPostings,
            icon: BriefcaseBusiness,
          },
          {
            label: "Candidates",
            href: routes.recruiter.applications,
            icon: FolderInput,
            // The CV inbox, the interview results and a single candidate (which lives under its posting).
            match: [
              routes.recruiter.applications,
              routes.recruiter.interviewResults,
            ],
          },
          {
            label: "Library",
            href: routes.recruiter.questionBank,
            icon: Library,
            // Questions and scoring guides are the lists of one library.
            match: [routes.recruiter.questionBank, routes.recruiter.rubrics],
          },
        ],
      },
      avatarNavigation,
      {
        id: "other",
        icon: Ellipsis,
        items: [
          {
            label: "Transactions",
            href: routes.recruiter.billing,
            icon: Wallet,
          },
        ],
      },
    ],
  },
  admin: {
    overview: {
      label: "Dashboard",
      href: routes.admin.dashboard,
      icon: LayoutDashboard,
    },
    groups: [
      {
        id: "governance",
        icon: Gavel,
        items: [
          { label: "Accounts", href: routes.admin.users, icon: UsersRound },
          {
            label: "Job Posting Moderation",
            href: routes.admin.jobPostings,
            icon: ShieldCheck,
          },
          {
            label: "Marketplace Review",
            href: routes.admin.marketplace,
            icon: Store,
          },
          {
            label: "Access Audit",
            href: routes.admin.accessAudit,
            icon: ScrollText,
          },
          {
            label: "Limit Requests",
            href: routes.admin.limitRequests,
            icon: Inbox,
          },
        ],
      },
      {
        id: "operations",
        icon: Workflow,
        items: [
          {
            label: "Interview Sessions",
            href: routes.admin.interviews,
            icon: Mic,
          },
          {
            label: "Voice Profiles",
            href: routes.admin.voices,
            icon: AudioLines,
          },
          {
            label: "Interview Guidelines",
            href: routes.admin.interviewGuidelines,
            icon: SlidersHorizontal,
          },
          {
            label: "Business Settings",
            href: routes.admin.businessSettings,
            icon: Settings2,
          },
          {
            label: "Scoring rubrics",
            href: routes.admin.rubrics,
            icon: ListChecks,
          },
          {
            label: "Question Taxonomy",
            href: routes.admin.questionTaxonomy,
            icon: FolderTree,
          },
          {
            label: "Question Bank Setup",
            href: routes.admin.questionBankSetup,
            icon: Wrench,
          },
          {
            label: "Plans & Limits",
            href: routes.admin.entitlements,
            icon: Gauge,
          },
        ],
      },
      {
        id: "finance",
        icon: ChartPie,
        items: [
          {
            label: "Payment Transactions",
            href: routes.admin.billing,
            icon: CreditCard,
          },
          {
            label: "Revenue Reports",
            href: routes.admin.revenue,
            icon: ChartNoAxesCombined,
          },
          {
            label: "AI Costs",
            href: routes.admin.aiCosts,
            icon: ChartGantt,
          },
        ],
      },
    ],
  },
};

export function getWorkspaceNavigationItems(role: ProductRole) {
  const { overview, groups } = workspaceNavigation[role];
  return [overview, ...groups.flatMap((group) => group.items)];
}

const sectionTabMeta: Record<
  WorkspaceSectionTab["key"],
  { label: string; icon: LucideIcon; keywords?: readonly string[] }
> = {
  "library.questions": { label: "Question Bank", icon: Library },
  "library.scoringGuides": {
    label: "Scoring Guides",
    icon: ClipboardList,
    keywords: ["Scoring Rubrics", "Rubrics"],
  },
  "candidates.inbox": { label: "Candidates", icon: FolderInput },
  "candidates.results": {
    label: "Interview Results",
    icon: ChartNoAxesCombined,
    keywords: ["Results", "Evaluations"],
  },
};

export function getWorkspaceSearchItems(role: ProductRole): NavigationItem[] {
  const base = getWorkspaceNavigationItems(role);
  const seen = new Set(base.map((item) => item.href));
  const extra: NavigationItem[] = [];

  if (role === "recruiter") {
    for (const tabs of Object.values(workspaceSections)) {
      for (const tab of tabs) {
        if (seen.has(tab.href)) continue;
        seen.add(tab.href);
        const meta = sectionTabMeta[tab.key];
        extra.push({
          label: meta.label,
          href: tab.href,
          icon: meta.icon,
          keywords: meta.keywords,
        });
      }
    }
  }

  for (const personal of [
    {
      label: "Your Profile",
      href: routes.profile,
      icon: UserRound,
      keywords: ["Profile", "Account"],
    },
    {
      label: "Account Security",
      href: routes.settings,
      icon: ShieldCheck,
      keywords: ["Security", "Settings", "Password", "2FA"],
    },
  ] satisfies NavigationItem[]) {
    if (!seen.has(personal.href)) {
      seen.add(personal.href);
      extra.push(personal);
    }
  }

  return [...base, ...extra];
}
export const roleLabels: Record<ProductRole, string> = {
  candidate: "Candidate",
  recruiter: "Recruiter",
  admin: "Administrator",
};
export function workspaceHome(role: ProductRole) {
  return role === "admin"
    ? routes.admin.dashboard
    : role === "recruiter"
      ? routes.recruiter.dashboard
      : routes.dashboard;
}
export function getActiveNavigation(role: ProductRole, url: string) {
  const pathname = url.split(/[?#]/)[0];
  const items = getWorkspaceNavigationItems(role);
  // A roadmap detail lives under its profile URL, but belongs to the roadmap library.
  if (
    role === "candidate" &&
    /^\/role-profiles\/[^/]+\/roadmap\/?$/.test(pathname)
  )
    return items.find((item) => item.href === routes.roadmaps);
  // A candidate opened from a posting lives under the posting URL but belongs to Candidates.
  if (
    role === "recruiter" &&
    /^\/recruiter\/job-postings\/[^/]+\/applications(\/|$)/.test(pathname)
  )
    return items.find((item) => item.href === routes.recruiter.applications);
  return items
    .flatMap((item) =>
      (item.match ?? [item.href]).map((prefix) => ({ item, prefix })),
    )
    .filter(
      ({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
    .sort((a, b) => b.prefix.length - a.prefix.length)[0]?.item;
}
export function isWorkspacePath(pathname: string) {
  return workspacePathPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

// The practice wizard. Writing or editing a Role Profile is a side action, not a step.
export const interviewSteps = [
  { label: "Role & topic", href: routes.interviews.new.setup },
  { label: "Interviewer & room", href: routes.interviews.new.interviewer },
  { label: "Check & start", href: routes.interviews.new.preflight },
];

// Sub-sections of one sidebar destination, shown as in-page tabs under the page title and as the
// second step of the header breadcrumb. They are deliberately not sidebar entries.
export type WorkspaceSection = "library" | "candidates";
export interface WorkspaceSectionTab {
  // The label's message key under common.shell.sections.
  key:
    | "library.questions"
    | "library.scoringGuides"
    | "candidates.inbox"
    | "candidates.results";
  href: string;
}
export const workspaceSections: Record<
  WorkspaceSection,
  readonly WorkspaceSectionTab[]
> = {
  library: [
    { key: "library.questions", href: routes.recruiter.questionBank },
    { key: "library.scoringGuides", href: routes.recruiter.rubrics },
  ],
  candidates: [
    { key: "candidates.inbox", href: routes.recruiter.applications },
    { key: "candidates.results", href: routes.recruiter.interviewResults },
  ],
};
export function isSectionTabActive(tab: WorkspaceSectionTab, url: string) {
  const pathname = url.split(/[?#]/)[0];
  return pathname === tab.href || pathname.startsWith(`${tab.href}/`);
}
export function getActiveSectionTab(url: string) {
  for (const [section, tabs] of Object.entries(workspaceSections))
    for (const tab of tabs)
      if (isSectionTabActive(tab, url))
        return { section: section as WorkspaceSection, tab };
  return undefined;
}

// The header breadcrumb's steps below the sidebar page and its section tab: one per level of the URL,
// so /recruiter/job-postings/:id/questions reads Postings / <posting> / Interview questions. A fixed
// segment gets its label key under common.shell.crumbs, named like the page's own title; an id stands
// for a record whose page names it (useBreadcrumbLabel). The current page and steps that are not
// pages of their own carry no href.
export type BreadcrumbStepKey =
  | "newJobPosting"
  | "newQuestion"
  | "newListing"
  | "newAvatar"
  | "newRoleProfile"
  | "newInterview"
  | "questionBankSettings"
  | "interviewQuestions"
  | "evaluationCriteria"
  | "interviewResults"
  | "myListings"
  | "uploadAvatar"
  | "setup"
  | "skills"
  | "jobDescription"
  | "interviewer"
  | "preflight";
export type BreadcrumbStep = { href?: string } & (
  { key: BreadcrumbStepKey } | { record: string }
);
// "new" and "settings" mean a different page under each parent, so these match the whole path.
const breadcrumbPageKeys: ReadonlyArray<readonly [RegExp, BreadcrumbStepKey]> =
  [
    [/^\/recruiter\/job-postings\/new$/, "newJobPosting"],
    [/^\/recruiter\/job-postings\/[^/]+\/questions$/, "interviewQuestions"],
    [/^\/recruiter\/job-postings\/[^/]+\/evaluation$/, "evaluationCriteria"],
    [/^\/recruiter\/question-bank\/new$/, "newQuestion"],
    [/^\/recruiter\/question-bank\/settings$/, "questionBankSettings"],
    [/^\/marketplace\/my-listings\/new$/, "newListing"],
    [/^\/avatar-studio\/new$/, "newAvatar"],
    [/^\/avatar-studio\/upload$/, "uploadAvatar"],
    [/^\/role-profiles\/new$/, "newRoleProfile"],
    [/^\/interviews\/new$/, "newInterview"],
  ];
const breadcrumbStepKeys: Readonly<Record<string, BreadcrumbStepKey>> = {
  "interview-results": "interviewResults",
  "my-listings": "myListings",
  setup: "setup",
  skills: "skills",
  "job-description": "jobDescription",
  interviewer: "interviewer",
  preflight: "preflight",
};
const notPages = [
  /^\/interviews\/new$/,
  /^\/recruiter\/interview-results\/[^/]+$/,
];
const decodeSegment = (segment: string) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

export function getBreadcrumbSteps(
  role: ProductRole,
  url: string,
  item: NavigationItem | undefined,
  section: { tab: WorkspaceSectionTab } | undefined,
): BreadcrumbStep[] {
  const pathname = url.split(/[?#]/)[0].replace(/(.)\/+$/, "$1");
  // These two live under another page's URL than the sidebar page they belong to.
  const roadmap = /^\/role-profiles\/([^/]+)\/roadmap$/.exec(pathname);
  if (role === "candidate" && roadmap) return [{ record: roadmap[1] }];
  const fromPosting =
    /^\/recruiter\/job-postings\/([^/]+)\/applications\/([^/]+)$/.exec(
      pathname,
    );
  if (role === "recruiter" && fromPosting)
    return [
      {
        record: fromPosting[1],
        href: routes.recruiter.jobPosting(fromPosting[1]),
      },
      { record: fromPosting[2] },
    ];
  const base = [...(item ? (item.match ?? [item.href]) : [])]
    .concat(section ? [section.tab.href] : [])
    .filter((prefix) => pathname.startsWith(`${prefix}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (!base) return [];
  const segments = pathname.slice(base.length).split("/").filter(Boolean);
  let href = base;
  return segments.map((segment, index) => {
    href = `${href}/${segment}`;
    const key =
      breadcrumbPageKeys.find(([page]) => page.test(href))?.[1] ??
      breadcrumbStepKeys[segment];
    const linked =
      index < segments.length - 1 && !notPages.some((page) => page.test(href));
    return {
      ...(key ? { key } : { record: decodeSegment(segment) }),
      ...(linked ? { href } : {}),
    };
  });
}
