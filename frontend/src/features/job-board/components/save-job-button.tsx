"use client";

import { Bookmark } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SaveJobButton({
  title,
  saved,
  onToggle,
  labelled = false,
  className,
}: {
  title: string;
  saved: boolean;
  onToggle: () => void;
  /** Shows the word beside the icon, where there is room for it. */
  labelled?: boolean;
  className?: string;
}) {
  const t = useTranslations("candidate.jobBoard.save");
  const label = t(saved ? "removeLabel" : "label", { title });
  return (
    <Button
      type="button"
      variant={labelled ? "outline" : "ghost"}
      size={labelled ? "lg" : "icon-lg"}
      aria-pressed={saved}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={cn(
        saved
          ? "text-tone-sun hover:text-tone-sun"
          : !labelled && "text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      <Bookmark
        aria-hidden
        className={cn("size-5", saved && "fill-current", labelled && "size-4")}
      />
      {labelled && t(saved ? "done" : "action")}
    </Button>
  );
}
