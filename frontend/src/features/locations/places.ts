import { useTranslations } from "next-intl";
import type { SearchSelectOption } from "@/components/ui/search-select";
import { foldAccents } from "@/lib/text/fold-accents";

/** How a job without a workplace is stored; `usePlaceName` puts it into the reader's words. */
export const REMOTE = "Remote";
const REMOTE_ALSO = ["Từ xa", "Làm từ xa", "Làm việc từ xa"];

// The 34 provinces and cities since 1 July 2025, with the former ones each took in, because people still search
// for those. The three with the most IT jobs come first, the others in alphabetical order. Migration 000103 gives
// older postings the same names, and the AI review (mergedInto in moderation_review_fields.go) knows the mergers.
export const PROVINCES: readonly {
  name: string;
  /** Other names for the same place. */
  also?: readonly string[];
  merged?: readonly string[];
}[] = [
  {
    name: "Hồ Chí Minh",
    also: ["HCM", "HCMC", "TP HCM", "Sài Gòn"],
    merged: ["Bình Dương", "Bà Rịa - Vũng Tàu"],
  },
  { name: "Hà Nội", also: ["HN"] },
  { name: "Đà Nẵng", merged: ["Quảng Nam"] },
  { name: "An Giang", merged: ["Kiên Giang"] },
  { name: "Bắc Ninh", merged: ["Bắc Giang"] },
  { name: "Cà Mau", merged: ["Bạc Liêu"] },
  { name: "Cao Bằng" },
  { name: "Cần Thơ", merged: ["Sóc Trăng", "Hậu Giang"] },
  { name: "Đắk Lắk", merged: ["Phú Yên"] },
  { name: "Điện Biên" },
  { name: "Đồng Nai", merged: ["Bình Phước"] },
  { name: "Đồng Tháp", merged: ["Tiền Giang"] },
  { name: "Gia Lai", merged: ["Bình Định"] },
  { name: "Hà Tĩnh" },
  { name: "Hải Phòng", merged: ["Hải Dương"] },
  { name: "Huế", also: ["Thừa Thiên Huế"] },
  { name: "Hưng Yên", merged: ["Thái Bình"] },
  { name: "Khánh Hòa", merged: ["Ninh Thuận"] },
  { name: "Lai Châu" },
  { name: "Lạng Sơn" },
  { name: "Lào Cai", merged: ["Yên Bái"] },
  { name: "Lâm Đồng", merged: ["Đắk Nông", "Bình Thuận"] },
  { name: "Nghệ An" },
  { name: "Ninh Bình", merged: ["Hà Nam", "Nam Định"] },
  { name: "Phú Thọ", merged: ["Vĩnh Phúc", "Hòa Bình"] },
  { name: "Quảng Ngãi", merged: ["Kon Tum"] },
  { name: "Quảng Ninh" },
  { name: "Quảng Trị", merged: ["Quảng Bình"] },
  { name: "Sơn La" },
  { name: "Tây Ninh", merged: ["Long An"] },
  { name: "Thái Nguyên", merged: ["Bắc Kạn"] },
  { name: "Thanh Hóa" },
  { name: "Tuyên Quang", merged: ["Hà Giang"] },
  { name: "Vĩnh Long", merged: ["Bến Tre", "Trà Vinh"] },
];

const key = (text: string) =>
  foldAccents(text)
    .replace(/[^a-z0-9]/g, "")
    .replace(/^(?:thanhpho|tp|tinh)(?=.)/, "")
    .replace(/(?<=.)city$/, "");

const byKey = new Map(
  [{ name: REMOTE, also: REMOTE_ALSO }, ...PROVINCES].flatMap(
    ({ name, also = [] }) =>
      [name, ...also].map((spelling) => [key(spelling), name] as const),
  ),
);

/**
 * The listed place a text names as a whole ("TP. HCM" is Hồ Chí Minh), or null. An address is no listed place, and
 * neither is a former province: it is offered in the search, never put in the place of what someone wrote.
 */
export const findPlace = (text: string): string | null =>
  byKey.get(key(text)) ?? null;

/** Shows a stored location: every place keeps its name, remote work is said in the reader's language. */
export function usePlaceName() {
  const t = useTranslations("common.places");
  return (location: string | null | undefined) =>
    location && findPlace(location) === REMOTE ? t("remote") : location;
}

/** The listed places as options, remote work first. */
export function usePlaceOptions(): SearchSelectOption[] {
  const t = useTranslations("common.places");
  return [
    {
      value: REMOTE,
      label: t("remote"),
      keywords: [REMOTE, ...REMOTE_ALSO].join(" "),
    },
    ...PROVINCES.map(({ name, also = [], merged = [] }) => ({
      value: name,
      label: name,
      // Former province names find the place that took them in; also as one word, the way "hanoi" and
      // "saigon" are often typed.
      keywords: [name, ...also, ...merged]
        .flatMap((spelling) => [spelling, spelling.replaceAll(" ", "")])
        .join(" "),
    })),
  ];
}
