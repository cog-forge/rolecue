import { useRef } from "react";
import {
  Coins,
  Eye,
  LockKeyhole,
  MoreHorizontal,
  SlidersHorizontal,
  UnlockKeyhole,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AdminAccount } from "../api/accounts";
import { isAccountLocked } from "../schemas/account-state";

export function AccountRowActions({
  user,
  checkedAt,
  disabled,
  onAction,
  onView,
}: {
  user: AdminAccount;
  checkedAt: number;
  disabled: boolean;
  onAction: (user: AdminAccount, trigger: HTMLButtonElement | null) => void;
  onView: (
    user: AdminAccount,
    trigger: HTMLButtonElement | null,
    tab?: "overview" | "coins" | "config",
  ) => void;
}) {
  const t = useTranslations("admin.accounts.actions");
  const trigger = useRef<HTMLButtonElement>(null);
  const openingDialog = useRef(false);
  const managed = user.role === "candidate" || user.role === "recruiter";
  const name = user.name?.trim() || user.email;
  const locked = isAccountLocked(user, checkedAt);
  const Icon = locked ? UnlockKeyhole : LockKeyhole;
  return (
    <div className="inline-flex items-center justify-end gap-1">
      {managed && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 px-2.5 text-xs"
          disabled={disabled}
          aria-label={t("configureLabel", { name })}
          onClick={(e) => onView(user, e.currentTarget, "config")}
        >
          <SlidersHorizontal className="size-3.5" aria-hidden />
          {t("configure")}
        </Button>
      )}
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) openingDialog.current = false;
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="ghost"
            className="size-9"
            disabled={disabled}
            aria-label={t("menu", { name })}
          >
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-48"
          onCloseAutoFocus={(event) => {
            if (openingDialog.current) event.preventDefault();
          }}
        >
          <DropdownMenuItem
            className="min-h-10"
            onSelect={() => {
              openingDialog.current = true;
              onView(user, trigger.current, "overview");
            }}
          >
            <Eye aria-hidden />
            {t("view")}
          </DropdownMenuItem>
          {managed && (
            <>
              <DropdownMenuItem
                className="min-h-10"
                onSelect={() => {
                  openingDialog.current = true;
                  onView(user, trigger.current, "coins");
                }}
              >
                <Coins aria-hidden />
                {t("adjustCoins")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="min-h-10"
                onSelect={() => {
                  openingDialog.current = true;
                  onView(user, trigger.current, "config");
                }}
              >
                <SlidersHorizontal aria-hidden />
                {t("configureOverrides")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            className="min-h-10"
            disabled={!managed || disabled}
            variant={locked ? "default" : "destructive"}
            onSelect={() => {
              openingDialog.current = true;
              onAction(user, trigger.current);
            }}
          >
            <Icon aria-hidden />
            {managed ? (locked ? t("unlock") : t("lock")) : t("readOnly")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
