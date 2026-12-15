import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { chipClass, chipStyle, isHexColor } from "../utils/colors";

export function LabelChip({
  name,
  color,
  onRemove,
  removeLabel,
  className,
}: {
  name: string;
  color?: string;
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-48 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium",
        !isHexColor(color) && chipClass(color),
        className,
      )}
      style={chipStyle(color)}
    >
      <span className="truncate">{name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? `Remove ${name}`}
          className="-mr-2 grid size-6 cursor-pointer place-items-center rounded-full opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3" aria-hidden />
        </button>
      )}
    </span>
  );
}
