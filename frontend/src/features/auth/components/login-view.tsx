import { useTranslations } from "next-intl";
import Image from "next/image";
import * as React from "react";
import { LanguageSwitcher } from "@/components/layout/language-switcher";

export interface LoginViewProps {
  children?: React.ReactNode;
}

export function LoginView({ children }: LoginViewProps) {
  const t = useTranslations("auth.login");
  return (
    <main className="min-h-screen bg-background text-foreground antialiased">
      <div className="flex min-h-screen">
        {/* Left column: Authentication surface */}
        <div className="flex min-h-screen w-full flex-col lg:w-1/2">
          <div className="flex justify-end px-4 pt-4 sm:px-8 sm:pt-6">
            <LanguageSwitcher />
          </div>
          <div className="mx-auto flex w-full max-w-140 flex-1 flex-col justify-center px-4 py-8 sm:px-12 sm:py-10 lg:px-16">
            <section
              aria-label={t("access")}
              className="relative mx-auto w-full max-w-100 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500"
            >
              {children}
            </section>
          </div>
        </div>

        <aside
          aria-hidden="true"
          className="relative hidden min-h-screen lg:block lg:w-1/2 p-3"
        >
          <div className="relative h-full w-full overflow-hidden rounded-3xl bg-hero">
            <Image
              src="/images/onboarding-art-blue.webp"
              alt=""
              fill
              loading="eager"
              sizes="(min-width: 1024px) 150vw, 1px"
              className="object-cover object-[32%_50%] motion-safe:transition-transform motion-safe:duration-700 motion-safe:hover:scale-[1.01]"
            />
          </div>
        </aside>
      </div>
    </main>
  );
}
