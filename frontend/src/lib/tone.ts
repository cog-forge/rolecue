import type { IconTileTone } from "@/components/ui/icon-tile";
import { routes } from "@/config/routes";

// One pastel per subject, the same on every screen: a reader learns that lilac is a role and yellow is
// money. Tones never carry a status; status has its own colours and always comes with words or an icon.
export const subjectTone = {
  practice: "brand",
  role: "lilac",
  application: "peach",
  score: "mint",
  money: "sun",
  people: "sky",
  avatar: "teal",
  attention: "rose",
} as const satisfies Record<string, IconTileTone>;

// The subject of each sidebar destination, for the tile beside its page title.
const destinationTone: Readonly<Record<string, IconTileTone>> = {
  [routes.roleProfiles.root]: subjectTone.role,
  [routes.roadmaps]: subjectTone.score,
  [routes.jobs]: subjectTone.role,
  [routes.applications]: subjectTone.application,
  [routes.avatarStudio]: subjectTone.avatar,
  [routes.marketplace]: subjectTone.avatar,
  [routes.billing]: subjectTone.money,
  [routes.recruiter.jobPostings]: subjectTone.role,
  [routes.recruiter.applications]: subjectTone.application,
  [routes.recruiter.billing]: subjectTone.money,
  [routes.admin.users]: subjectTone.people,
  [routes.admin.jobPostings]: subjectTone.role,
  [routes.admin.marketplace]: subjectTone.avatar,
  [routes.admin.accessAudit]: subjectTone.attention,
  [routes.admin.voices]: subjectTone.avatar,
  [routes.admin.rubrics]: subjectTone.score,
  [routes.admin.businessSettings]: subjectTone.money,
  [routes.admin.entitlements]: subjectTone.people,
  [routes.admin.billing]: subjectTone.money,
  [routes.admin.revenue]: subjectTone.money,
  [routes.admin.aiCosts]: subjectTone.money,
};

export function toneOfDestination(href: string): IconTileTone {
  return destinationTone[href] ?? subjectTone.practice;
}
