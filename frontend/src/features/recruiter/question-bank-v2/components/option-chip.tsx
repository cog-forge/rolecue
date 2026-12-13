import { cn } from "@/lib/utils";
import { chipStyle, isHexColor } from "../utils/colors";

/** A value of a configurable list (status, difficulty, ...) as a tinted chip in its configured colour. */
export function OptionChip({
  name,
  color,
  className,
  title,
}: {
  name: string;
  color?: string;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title ?? name}
      className={cn(
        "inline-flex max-w-full items-center rounded-md px-2 py-0.5 text-xs font-medium",
        !isHexColor(color) && "bg-muted text-muted-foreground",
        className,
      )}
      style={chipStyle(color)}
    >
      <span className="truncate">{name}</span>
    </span>
  );
}
