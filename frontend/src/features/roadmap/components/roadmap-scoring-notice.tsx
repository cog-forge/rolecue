import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function RoadmapScoringNotice() {
  const t = useTranslations("candidate.roadmap");

  return (
    <Alert role="note">
      <Info aria-hidden="true" />
      <AlertDescription>{t("flaggedPracticePolicy")}</AlertDescription>
    </Alert>
  );
}
