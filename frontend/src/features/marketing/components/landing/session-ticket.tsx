"use client";

import { useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { RoleCueMark } from "@/components/brand/rolecue-mark";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { usePublicPrices } from "@/lib/pricing/use-public-prices";
import { cn } from "@/lib/utils";
import { STARTER_PACK, ticketSessions } from "../../lib/ticket";
import { landingFocus } from "../rolecue-landing-styles";

// A round bite out of every corner, so the pieces meet like a perforated ticket.
const bite = (corner: string) =>
  `radial-gradient(circle at ${corner}, transparent 11px, black 11.5px) ${corner} / 51% 51% no-repeat`;
const perforated: CSSProperties = {
  mask: ["0 0", "100% 0", "0 100%", "100% 100%"].map(bite).join(", "),
};

/** The smallest coin pack as a ticket with one stub for each session it pays for. A stub can be torn off. */
export function SessionTicket() {
  const t = useTranslations("public.landing.ticket");
  const fmt = useFormatters();
  const coins = usePublicPrices().practice_coins;
  const { stubs } = ticketSessions(coins);
  const [torn, setTorn] = useState<readonly number[]>([]);
  return (
    <div className="flex -rotate-4 drop-shadow-[0_22px_34px_rgb(20_60_130/24%)] max-[860px]:-rotate-2 max-[860px]:flex-wrap">
      <div
        style={perforated}
        className="flex h-67.5 flex-[2.1] flex-col justify-end bg-(--rolecue-button-primary) p-6.5 text-white max-[860px]:h-45 max-[860px]:flex-[1_0_100%]"
      >
        <span className="mb-auto grid size-13 place-items-center rounded-[14px] bg-white p-1.5">
          <RoleCueMark alt="" className="size-full object-contain" />
        </span>
        <span className="text-[clamp(34px,3vw,46px)] leading-none font-[850] tracking-[-0.04em] whitespace-nowrap">
          {fmt.usdCents(STARTER_PACK.priceUsdCents)}
        </span>
        <span className="mt-1.5 text-xl font-semibold">
          {fmt.coins(STARTER_PACK.coins)}
        </span>
      </div>
      {Array.from({ length: stubs }, (_, index) => {
        const session = index + 1;
        const used = torn.includes(session);
        return (
          <button
            key={session}
            type="button"
            style={perforated}
            aria-pressed={used}
            aria-label={t("session", { session, coins: fmt.coins(coins) })}
            onClick={() =>
              setTorn(
                used
                  ? torn.filter((one) => one !== session)
                  : [...torn, session],
              )
            }
            className={cn(
              landingFocus,
              "grid h-67.5 flex-1 cursor-pointer content-center justify-items-center gap-1.5 border-l-3 border-dashed border-l-[rgb(28_92_196/35%)] bg-white text-(--rolecue-ink) transition-transform duration-(--duration-slow) ease-(--ease-smooth-out) focus-visible:bg-(--rolecue-surface-soft) motion-reduce:transition-none max-[860px]:h-30 max-[860px]:border-l-2",
              used
                ? "transform-[translate(14px,34px)_rotate(11deg)]"
                : "hover:transform-[translate(4px,-10px)_rotate(3deg)]",
            )}
          >
            <span
              className={cn(
                "text-[46px] leading-none font-[850] tracking-[-0.04em]",
                used && "opacity-45",
              )}
            >
              {session}
            </span>
            <span
              className={cn(
                "text-base text-(--rolecue-ink-muted)",
                used && "opacity-45",
              )}
            >
              {fmt.coins(coins)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
