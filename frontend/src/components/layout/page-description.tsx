"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Info } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// Recruiter and Admin screens are for people who know them, so a page's explanation sits behind an
// info icon next to the title instead of a paragraph under it. Their route layouts turn this on;
// every other screen keeps the paragraph.
const QuietPages = createContext(false);

export function QuietPagesProvider({ children }: { children: ReactNode }) {
  return <QuietPages.Provider value>{children}</QuietPages.Provider>;
}

/** The icon beside the title (quiet screens only). The text stays in the page for screen readers. */
export function PageDescriptionHint({ children }: { children: ReactNode }) {
  if (!useContext(QuietPages)) return null;
  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="About this page"
              className="grid size-6 shrink-0 cursor-help place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Info className="size-4.5" aria-hidden />
            </button>
          </TooltipTrigger>
          <TooltipContent
            side="bottom"
            align="start"
            className="max-w-sm text-xs leading-relaxed"
          >
            {children}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <span className="sr-only">{children}</span>
    </>
  );
}

/** The paragraph under the title (every screen that is not quiet). */
export function PageDescriptionText({ children }: { children: ReactNode }) {
  if (useContext(QuietPages)) return null;
  return (
    <p className="max-w-[68ch] text-sm leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}
