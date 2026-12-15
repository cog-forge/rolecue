"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@/components/ui/error-state";
import { routes } from "@/config/routes";

export default function PublicError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("common.globalError");

  return (
    <main
      id="main-content"
      data-rolecue-theme="light"
      className="flex min-h-[70vh] w-full items-center justify-center bg-background p-4 text-foreground"
    >
      <ErrorState
        variant="card"
        headingLevel={1}
        title={t("title")}
        description={t("description")}
        retryLabel={t("retry")}
        error={error}
        onRetry={reset}
        homeHref={routes.home}
        className="max-w-xl"
      />
    </main>
  );
}
