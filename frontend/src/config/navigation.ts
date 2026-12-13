import {
  BookOpen,
  ChartGantt,
  ChartPie,
  Compass,
  FolderInput,
  FolderTree,
  Video,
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
  Inbox,
  Library,
  Wrench,
  Gauge,
  SlidersHorizontal,
  ListChecks,
  FilePlus2,
  type LucideIcon,
} from "lucide-react";
import type { ProductRole } from "./permissions";
import { routes } from "./routes";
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
            label: "My Job Postings",
            href: routes.recruiter.jobPostings,
            icon: BriefcaseBusiness,
          },
          {
            label: "Received Applications",
            href: routes.recruiter.applications,
            icon: FolderInput,
          },
          {
            label: "Interview Results",
            href: routes.recruiter.interviewResults,
            icon: Video,
          },
          {
            label: "Scoring Guides",
            href: routes.recruiter.rubrics,
            icon: ListChecks,
          },
        ],
      },
      {
        id: "questionBank",
        icon: BookOpen,
        items: [
          {
            label: "My Questions",
            href: routes.recruiter.questionBank,
            icon: Library,
            match: [routes.recruiter.questionBank],
          },
          {
            label: "New Question",
            href: routes.recruiter.questionBankNew,
            icon: FilePlus2,
          },
          {
            label: "Question Bank Settings",
            href: routes.recruiter.questionBankSettings,
            icon: FolderTree,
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
          {
            label: "Limit Requests",
            href: routes.admin.limitRequests,
            icon: Inbox,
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
  return [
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
  ].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export const interviewSteps = [
  { label: "Role Profile", href: routes.interviews.new.jobDescription },
  { label: "Requirements", href: routes.interviews.new.skills },
  { label: "Setup", href: routes.interviews.new.setup },
  { label: "Interviewer", href: routes.interviews.new.interviewer },
  { label: "Preflight", href: routes.interviews.new.preflight },
];
