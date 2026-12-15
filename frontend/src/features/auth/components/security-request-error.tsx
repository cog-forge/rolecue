import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { reauthenticationHref } from "../utils/auth-navigation";
import {
  securityErrorCode,
  securityErrorMessage,
} from "../utils/security-errors";
import { useTranslations } from "next-intl";

export function SecurityRequestError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const te = useTranslations("errors");
  const t = useTranslations("auth.security");
  return (
    <div
      role="alert"
      className="space-y-3 rounded-xl border border-destructive/25 bg-destructive/5 p-4"
    >
      <div className="flex items-start gap-2.5 text-sm text-destructive">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>{securityErrorMessage(error, te)}</p>
      </div>
      {securityErrorCode(error) === "SESSION_NOT_FRESH" ? (
        <Button asChild variant="outline" className="min-h-11">
          <Link href={reauthenticationHref(routes.settings)}>
            {t("request.signInAgain")}
          </Link>
        </Button>
      ) : (
        onRetry && (
          <Button variant="outline" className="min-h-11" onClick={onRetry}>
            {t("retry")}
          </Button>
        )
      )}
    </div>
  );
}
