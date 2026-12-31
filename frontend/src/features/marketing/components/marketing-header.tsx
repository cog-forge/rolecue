"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMotionValueEvent, useScroll } from "motion/react";
import { ArrowRight, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoleCueMark } from "@/components/brand/rolecue-mark";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { routes } from "@/config/routes";
import { workspaceHome } from "@/config/navigation";
import type { ProductRole } from "@/config/permissions";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/utils";
import { landingFocus } from "./rolecue-landing-styles";

const navigation = [
  { href: "#how", label: "how" },
  { href: "#room", label: "room" },
  { href: "#recruiters", label: "recruiters" },
  { href: "#pricing", label: "pricing" },
  { href: "#questions", label: "questions" },
] as const;

const compactHeaderThreshold = 48;

const navLink = cn(
  landingFocus,
  "grid min-h-11 place-items-center rounded-full px-3.5 text-base font-semibold text-(--rolecue-ink) no-underline transition-colors duration-(--duration-quick) hover:bg-[rgb(28_92_196/9%)] motion-reduce:transition-none",
);

const accountLink =
  "border-0 bg-(--rolecue-ink) font-semibold text-white shadow-none hover:bg-[#2a3f68] hover:text-white";

const mobileNavLink = cn(
  landingFocus,
  "flex min-h-12 items-center justify-between border-b border-(--rolecue-border-soft) px-3 text-base font-medium text-(--rolecue-ink) no-underline transition-colors duration-150 hover:text-(--rolecue-brand-blue) motion-reduce:transition-none",
);

function resolveWorkspaceHref(role: unknown) {
  if (role === "admin" || role === "recruiter" || role === "candidate") {
    return workspaceHome(role as ProductRole);
  }
  return routes.dashboard;
}

export function MarketingHeader() {
  const common = useTranslations("common");
  const t = useTranslations("public.header");
  const [isCompact, setIsCompact] = useState(false);
  const { scrollY } = useScroll();
  const { data: session, isPending } = authClient.useSession();
  const signedIn = Boolean(session?.user);
  const accountHref = signedIn
    ? resolveWorkspaceHref(
        (session?.user as { role?: unknown } | undefined)?.role,
      )
    : routes.login;
  // Until the session is known, neither label is true: the key is there, its words are not.
  const accountLabel = (
    <span className={isPending ? "invisible" : undefined}>
      {signedIn ? t("openWorkspace") : t("signIn")}
    </span>
  );

  useMotionValueEvent(scrollY, "change", (current) => {
    const shouldBeCompact = current > compactHeaderThreshold;
    setIsCompact((wasCompact) =>
      wasCompact === shouldBeCompact ? wasCompact : shouldBeCompact,
    );
  });

  return (
    <>
      <a
        className={cn(
          landingFocus,
          "fixed top-3 left-3 z-100 translate-y-[-160%] rounded-lg bg-(--rolecue-ink) px-4 py-3 text-(--rolecue-on-primary) transition-transform duration-150 focus:translate-y-0 motion-reduce:transition-none",
        )}
        href="#main-content"
      >
        {common("skipToContent")}
      </a>

      <header className="pointer-events-none sticky top-0 z-60 flex h-[5.3rem] justify-center -mb-[5.3rem] max-[760px]:h-19 max-[760px]:-mb-19">
        <nav
          aria-label={t("mainNavigation")}
          className={cn(
            "pointer-events-auto min-w-0 h-full transition-[width,height,margin,padding,border-radius,background-color,border-color,box-shadow] duration-400 ease-[cubic-bezier(0.22,0.61,0.36,1)] motion-reduce:transition-none! max-[760px]:px-3",
            isCompact
              ? "mt-3 h-14 w-[min(1240px,calc(100%-2rem))] rounded-full border border-(--rolecue-border-soft) bg-white/92 px-3 shadow-[0_8px_30px_rgb(10_30_70/14%)]"
              : "mt-2 sm:mt-3 lg:mt-4 h-[4.2rem] w-full max-w-[1440px] border-transparent bg-transparent shadow-none px-4 sm:px-8 lg:px-12 max-[760px]:w-[calc(100%-1.5rem)] sm:max-[760px]:w-[calc(100%-2.5rem)]",
          )}
        >
          <div className="grid h-full grid-cols-[auto_1fr] items-center gap-6 max-[760px]:grid-cols-[minmax(0,1fr)_auto] max-[760px]:gap-3">
            <Link
              aria-label={t("home")}
              className={cn(
                landingFocus,
                "inline-flex items-center gap-2.5 justify-self-start transition-transform duration-300",
              )}
              href={routes.home}
            >
              <div
                className={cn(
                  "transition-[width,height] duration-400 ease-[cubic-bezier(0.22,0.61,0.36,1)] motion-reduce:transition-none!",
                  isCompact
                    ? "size-9 max-[760px]:size-8"
                    : "size-10 sm:size-11 max-[760px]:size-9",
                )}
              >
                <RoleCueMark
                  alt=""
                  className="size-full object-contain"
                  priority
                />
              </div>
              <span
                className={cn(
                  "font-bold tracking-tight text-(--rolecue-ink) transition-[opacity,font-size] duration-300 motion-reduce:transition-none",
                  isCompact
                    ? "text-lg max-[600px]:hidden"
                    : "text-xl max-[380px]:hidden sm:text-2xl",
                )}
              >
                RoleCue
              </span>
            </Link>

            <div className="flex items-center gap-2 justify-self-end">
              <div className="flex items-center gap-1 max-[1080px]:hidden">
                {navigation.map((item) => (
                  <a className={navLink} href={item.href} key={item.href}>
                    {t(item.label)}
                  </a>
                ))}
              </div>
              <LanguageSwitcher
                className={cn(
                  landingFocus,
                  "px-2 hover:bg-(--rolecue-surface-soft) max-[760px]:px-1",
                )}
              />
              <Button
                asChild
                className={cn(
                  accountLink,
                  landingFocus,
                  "h-11 min-w-40 px-5 text-base max-[760px]:min-w-0 max-[760px]:px-4 max-[760px]:text-sm",
                )}
              >
                <Link href={accountHref}>{accountLabel}</Link>
              </Button>

              <Sheet>
                <SheetTrigger asChild>
                  <Button
                    aria-label={t("openNavigation")}
                    title={t("openNavigation")}
                    className={cn(
                      landingFocus,
                      "hidden size-11 cursor-pointer rounded-full border-(--rolecue-border) bg-(--rolecue-surface) p-0 text-(--rolecue-ink) shadow-none hover:border-(--rolecue-border-strong) hover:bg-(--rolecue-surface-soft) max-[1080px]:inline-flex",
                    )}
                    size="icon"
                    type="button"
                    variant="outline"
                  >
                    <Menu aria-hidden="true" size={19} strokeWidth={1.8} />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  className="inset-x-3! top-3! h-auto gap-2 rounded-xl border border-(--rolecue-border) bg-(--rolecue-surface) p-3 shadow-(--rolecue-shadow-media) motion-reduce:animate-none! motion-reduce:transition-none!"
                  side="top"
                  showCloseButton={false}
                >
                  <div className="flex min-h-11 items-center justify-between px-2">
                    <SheetTitle className="text-sm font-semibold text-(--rolecue-ink)">
                      {t("explore")}
                    </SheetTitle>
                    <SheetDescription className="sr-only">
                      {t("navigationDescription")}
                    </SheetDescription>
                    <SheetClose asChild>
                      <Button
                        aria-label={t("closeNavigation")}
                        title={t("closeNavigation")}
                        className={cn(
                          landingFocus,
                          "size-11 cursor-pointer rounded-lg bg-(--rolecue-surface-soft) text-(--rolecue-ink) hover:bg-(--rolecue-border-soft)",
                        )}
                        size="icon"
                        type="button"
                        variant="ghost"
                      >
                        <X aria-hidden="true" size={19} strokeWidth={1.8} />
                      </Button>
                    </SheetClose>
                  </div>
                  <nav aria-label={t("mobileNavigation")} className="grid">
                    {navigation.map((item) => (
                      <SheetClose asChild key={item.href}>
                        <a className={mobileNavLink} href={item.href}>
                          {t(item.label)}
                        </a>
                      </SheetClose>
                    ))}
                    <SheetClose asChild>
                      <Link
                        className={cn(
                          accountLink,
                          landingFocus,
                          "group/button mt-3 flex min-h-12 w-full items-center justify-between rounded-full px-5 text-base no-underline",
                        )}
                        href={accountHref}
                      >
                        {accountLabel}
                        <ArrowRight
                          aria-hidden="true"
                          className="transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) group-hover/button:translate-x-1 motion-reduce:transform-none! motion-reduce:transition-none!"
                          size={16}
                        />
                      </Link>
                    </SheetClose>
                  </nav>
                </SheetContent>
              </Sheet>
            </div>
          </div>
        </nav>
      </header>
    </>
  );
}
