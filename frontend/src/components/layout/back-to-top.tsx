"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

// A floating button that appears once the page is scrolled and takes the reader back to the top.
export function BackToTop() {
  const t = useTranslations("common.actions");
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 480);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!visible) return null;
  return (
    <Button
      type="button"
      size="icon"
      variant="outline"
      aria-label={t("backToTop")}
      title={t("backToTop")}
      onClick={() =>
        window.scrollTo({
          top: 0,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "auto"
            : "smooth",
        })
      }
      className="fixed right-5 bottom-20 z-30 size-11 cursor-pointer rounded-full bg-background shadow-md motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2"
    >
      <ArrowUp aria-hidden />
    </Button>
  );
}
