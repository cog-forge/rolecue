"use client";
import { QueryProvider } from "./query-provider";
import { GooeyToaster } from "@/components/ui/goey-toaster";
import { MotionConfig, useReducedMotion } from "motion/react";
import { WorkspacePreferencesProvider } from "./workspace-provider";
export function AppProviders({ children }: { children: React.ReactNode }) {
  const reducedMotion = useReducedMotion();
  return (
    <MotionConfig reducedMotion="user">
      <QueryProvider>
        <WorkspacePreferencesProvider>
          {children}
          <GooeyToaster spring={!reducedMotion} />
        </WorkspacePreferencesProvider>
      </QueryProvider>
    </MotionConfig>
  );
}
