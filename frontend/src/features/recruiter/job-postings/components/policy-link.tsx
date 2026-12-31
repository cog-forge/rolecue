"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";

// The Job Posting Policy. It opens in a new tab so the posting draft stays as it is.
export function PolicyLink({ children }: { children: ReactNode }) {
  const t = useTranslations("common.labels");
  return (
    <Link
      href={routes.postingPolicy}
      target="_blank"
      rel="noopener"
      className="rounded-sm font-medium text-brand-primary-ink underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
      <span className="sr-only"> {t("opensInNewTab")}</span>
    </Link>
  );
}
