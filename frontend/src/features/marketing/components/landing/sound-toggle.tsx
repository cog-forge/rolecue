import { useTranslations } from "next-intl";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The scene is silent until the visitor asks for sound. */
export function SoundToggle({
  on,
  shown,
  onToggle,
}: {
  on: boolean;
  shown: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("public.landing.door");
  const Icon = on ? Volume2 : VolumeX;
  return (
    <Button
      type="button"
      variant="ghost"
      aria-pressed={on}
      onClick={onToggle}
      className={cn(
        "absolute right-[max(24px,calc((100vw-1240px)/2))] bottom-[10%] z-20 h-12 gap-2.5 border-white/40 bg-[rgb(10_8_6/55%)] px-5 text-base font-semibold text-white hover:bg-[rgb(10_8_6/85%)] hover:text-white focus-visible:outline-white max-[860px]:right-auto max-[860px]:bottom-[7%] max-[860px]:left-6 motion-reduce:hidden",
        !shown && "invisible",
      )}
    >
      <Icon aria-hidden="true" className="size-5" />
      {on ? t("soundOff") : t("soundOn")}
    </Button>
  );
}
