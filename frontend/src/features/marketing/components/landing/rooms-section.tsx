import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { landingContainer, landingTitle } from "../rolecue-landing-styles";
import { RoomSplit } from "./room-split";

export function RoomsSection() {
  const t = useTranslations("public.landing.rooms");
  return (
    <section
      aria-labelledby="landing-rooms-title"
      className="bg-(--landing-night) pt-[clamp(60px,8vw,120px)] text-white"
    >
      <div
        className={cn(
          landingContainer,
          "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-end gap-x-18 gap-y-5 pb-[clamp(30px,4vw,60px)] max-[860px]:grid-cols-1",
        )}
      >
        <h2 id="landing-rooms-title" className={landingTitle}>
          {t("title")}
        </h2>
        <p className="m-0 max-w-[46ch] text-[19px] text-[#e6dccf]">
          {t("text")}
        </p>
      </div>
      <RoomSplit />
    </section>
  );
}
