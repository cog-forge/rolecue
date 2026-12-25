import type { ComponentProps } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { landingButtonFocus } from "./rolecue-landing-styles";

/** The landing's main action: a blue key that goes down when it is pressed. */
export function LandingCtaLink({
  className,
  children,
  ...props
}: Pick<ComponentProps<typeof Link>, "href" | "children" | "className">) {
  return (
    <Button
      asChild
      className={cn(
        landingButtonFocus,
        "group/cta h-14 gap-4.5 border-0 bg-(--rolecue-button-primary) pr-2 pl-6.5 text-lg font-bold text-(--rolecue-on-primary) shadow-[0_5px_0_var(--landing-press)] transition-[translate,box-shadow] duration-(--duration-quick) hover:translate-y-0.5 hover:bg-(--rolecue-button-primary) hover:shadow-[0_3px_0_var(--landing-press)] active:translate-y-[5px]! active:shadow-none! motion-safe:hover:not-disabled:scale-100 motion-safe:active:not-aria-[haspopup]:scale-100 motion-reduce:transition-none",
        className,
      )}
    >
      <Link {...props}>
        {children}
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-(--rolecue-button-primary)">
          <ArrowRight
            aria-hidden="true"
            strokeWidth={2.6}
            className="size-5 transition-transform duration-(--duration-fast) group-hover/cta:translate-x-0.5 motion-reduce:transition-none"
          />
        </span>
      </Link>
    </Button>
  );
}
