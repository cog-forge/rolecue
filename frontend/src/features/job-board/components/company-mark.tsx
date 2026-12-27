import { cn } from "@/lib/utils";

// Postings carry no logo, so a company shows its initials in one of the pastels; the same name always gets the same one.
const tones = [
  "bg-tone-sky-soft text-tone-sky",
  "bg-tone-mint-soft text-tone-mint",
  "bg-tone-peach-soft text-tone-peach",
  "bg-tone-lilac-soft text-tone-lilac",
  "bg-tone-teal-soft text-tone-teal",
  "bg-tone-rose-soft text-tone-rose",
] as const;

export function CompanyMark({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => (word ? Array.from(word)[0] : ""))
    .join("")
    .toUpperCase();
  const code = Array.from(name).reduce(
    (sum, letter) => sum + (letter.codePointAt(0) ?? 0),
    0,
  );
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-12 shrink-0 place-items-center rounded-xl font-heading text-lg leading-none font-extrabold",
        tones[code % tones.length],
        className,
      )}
    >
      {initials}
    </span>
  );
}
