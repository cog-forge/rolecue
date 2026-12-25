import type { IconTileTone } from "@/components/ui/icon-tile";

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
