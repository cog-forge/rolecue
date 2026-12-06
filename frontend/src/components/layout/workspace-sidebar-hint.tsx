import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function WorkspaceSidebarHint({
  label,
  enabled,
  children,
}: {
  label: string;
  enabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      {enabled && (
        <TooltipContent side="right" sideOffset={12} className="z-100">
          {label}
        </TooltipContent>
      )}
    </Tooltip>
  );
}
