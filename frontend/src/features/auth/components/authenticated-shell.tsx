"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";
import {
  getPendingCount,
  moderationKeys,
} from "@/features/admin/moderation/api/moderation";
import { useNewTodayCount } from "@/features/job-board/hooks/use-new-today-count";
import { WalletPurchase } from "@/features/billing/components/wallet-purchase";
import {
  applicationKeys,
  getPendingApplicationCount,
} from "@/features/recruiter/applications/api/applications";
import { ApplicationShell } from "@/components/layout/application-shell";
import type { NavigationBadges } from "@/components/layout/workspace-sidebar-navigation";
import { useSessionUser } from "./session-gate";
import { useSignOut } from "../hooks/use-sign-out";

export function AuthenticatedShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = useTranslations("common.shell.badges");
  const user = useSessionUser();
  const pendingReviews = useQuery({
    queryKey: moderationKeys.pendingCount(user.id),
    queryFn: ({ signal }) => getPendingCount(signal),
    enabled: user.role === "admin",
    retry: false,
    refetchOnWindowFocus: true,
    // Check for new submissions while admin is active; background polling stays disabled.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const newPostings = useNewTodayCount(user.role === "candidate");
  const pendingApplications = useQuery({
    queryKey: applicationKeys.pendingCount(user.id),
    queryFn: ({ signal }) => getPendingApplicationCount(signal),
    enabled: user.role === "recruiter",
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const { signOut, pending, error } = useSignOut();
  let navigationBadges: NavigationBadges | undefined;
  if (user.role === "admin" && pendingReviews.isSuccess) {
    const count = pendingReviews.data;
    navigationBadges = {
      [routes.admin.jobPostings]: {
        count,
        description: t("pendingReview", { count }),
      },
    };
  } else if (user.role === "candidate" && newPostings.isSuccess) {
    const count = newPostings.data;
    navigationBadges = {
      [routes.jobs]: { count, description: t("newToday", { count }) },
    };
  } else if (user.role === "recruiter" && pendingApplications.isSuccess) {
    const count = pendingApplications.data;
    navigationBadges = {
      [routes.recruiter.applications]: {
        count,
        description: t("pendingApplicationReview", { count }),
      },
    };
  }
  return (
    <ApplicationShell
      user={user}
      navigationBadges={navigationBadges}
      sidebarFooter={
        user.role === "admin"
          ? undefined
          : (collapsed) => (
              <WalletPurchase
                key={user.id}
                userId={user.id}
                role={user.role}
                collapsed={collapsed}
              />
            )
      }
      onSignOut={signOut}
      signingOut={pending}
      signOutError={error}
    >
      {children}
    </ApplicationShell>
  );
}
