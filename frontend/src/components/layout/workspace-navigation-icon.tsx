"use client";

import { useEffect, useRef } from "react";
import { useWorkspacePreferences } from "@/providers/workspace-provider";
import {
  LayoutDashboard,
  FileText,
  History,
  UserRound,
  BriefcaseBusiness,
  ClipboardList,
  CreditCard,
  UsersRound,
  ShieldCheck,
  Mic,
  SlidersHorizontal,
  BrainCircuit,
  ListChecks,
  AudioLines,
  ChartNoAxesCombined,
  MessageSquare,
  Compass,
  IdCard,
  ScanFace,
  Gavel,
  Workflow,
  ChartPie,
  FolderInput,
  type LucideIcon,
} from "lucide-react";
import { LayoutGridIcon } from "@/components/icons/animated/layout-grid";
import { FileTextIcon } from "@/components/icons/animated/file-text";
import { HistoryIcon } from "@/components/icons/animated/history";
import { UserIcon } from "@/components/icons/animated/user";
import { BriefcaseBusinessIcon } from "@/components/icons/animated/briefcase-business";
import { ClipboardCheckIcon } from "@/components/icons/animated/clipboard-check";
import { CreditCardIcon } from "@/components/icons/animated/credit-card";
import { UsersRoundIcon } from "@/components/icons/animated/users-round";
import { ShieldCheckIcon } from "@/components/icons/animated/shield-check";
import { MicIcon } from "@/components/icons/animated/mic";
import { SlidersHorizontalIcon } from "@/components/icons/animated/sliders-horizontal";
import { BrainIcon } from "@/components/icons/animated/brain";
import { AudioLinesIcon } from "@/components/icons/animated/audio-lines";
import { ChartLineIcon } from "@/components/icons/animated/chart-line";

import { MessageSquareIcon } from "@/components/icons/animated/message-square";
import { CompassIcon } from "@/components/icons/animated/compass";
import { IdCardIcon } from "@/components/icons/animated/id-card";
import { ScanFaceIcon } from "@/components/icons/animated/scan-face";
import { GavelIcon } from "@/components/icons/animated/gavel";
import { WorkflowIcon } from "@/components/icons/animated/workflow";
import { ChartPieIcon } from "@/components/icons/animated/chart-pie";
import { FolderInputIcon } from "@/components/icons/animated/folder-input";

export const workspaceAnimatedIcons: ReadonlyMap<
  LucideIcon,
  typeof LayoutGridIcon
> = new Map([
  [LayoutDashboard, LayoutGridIcon],
  [FileText, FileTextIcon],
  [History, HistoryIcon],
  [UserRound, UserIcon],
  [BriefcaseBusiness, BriefcaseBusinessIcon],
  [ClipboardList, ClipboardCheckIcon],
  [CreditCard, CreditCardIcon],
  [UsersRound, UsersRoundIcon],
  [ShieldCheck, ShieldCheckIcon],
  [Mic, MicIcon],
  [SlidersHorizontal, SlidersHorizontalIcon],
  [BrainCircuit, BrainIcon],
  [ListChecks, ClipboardCheckIcon],
  [AudioLines, AudioLinesIcon],
  [ChartNoAxesCombined, ChartLineIcon],
  [MessageSquare, MessageSquareIcon],
  [Compass, CompassIcon],
  [IdCard, IdCardIcon],
  [ScanFace, ScanFaceIcon],
  [Gavel, GavelIcon],
  [Workflow, WorkflowIcon],
  [ChartPie, ChartPieIcon],
  [FolderInput, FolderInputIcon],
]);

// Drive the upstream icon from the entire navigation row, including keyboard focus.
export function WorkspaceNavigationIcon({
  icon: Icon,
  animatedIcon: AnimatedIcon,
  animate,
}: {
  icon: LucideIcon;
  animatedIcon: typeof LayoutGridIcon | undefined;
  animate: boolean;
}) {
  const { reducedMotion } = useWorkspacePreferences();
  const handle = useRef<{
    startAnimation: () => void;
    stopAnimation: () => void;
  }>(null);
  useEffect(() => {
    if (reducedMotion || !handle.current) return;
    if (animate) handle.current.startAnimation();
    else handle.current.stopAnimation();
  }, [animate, reducedMotion]);
  if (reducedMotion || !AnimatedIcon)
    return <Icon className="size-[18px]" strokeWidth={1.6} aria-hidden />;
  return (
    <AnimatedIcon
      ref={handle}
      size={18}
      aria-hidden
      className="[&_svg]:stroke-[1.6]"
    />
  );
}
