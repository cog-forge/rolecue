import {
  ChartGantt,
  ChartPie,
  Compass,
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
}
export interface NavigationGroup {
  id:
    | "practice"
    | "career"
    | "avatar"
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
  transactions?: NavigationItem;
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
    ],
    transactions: { label: "Transactions", href: routes.billing, icon: Wallet },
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
    ],
    transactions: {
      label: "Transactions",
      href: routes.recruiter.billing,
      icon: Wallet,
    },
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
  const { overview, groups, transactions } = workspaceNavigation[role];
  const items = [overview, ...groups.flatMap((group) => group.items)];
  if (transactions) items.push(transactions);
  return items;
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
