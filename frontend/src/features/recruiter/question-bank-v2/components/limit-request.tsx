"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  cancelLimitRequest,
  limitRequestKeys,
  myLimitRequests,
  requestLimit,
} from "../api/qbank2";

const KEY = "qbank.max_active_questions";

/** The recruiter's requests to raise the question limit, newest first. */
export function useLimitRequests() {
  const user = useSessionUser();
  return useQuery({
    queryKey: limitRequestKeys.mine(user.id),
    queryFn: () => myLimitRequests(),
    staleTime: 15_000,
  });
}

// "Ask for more" on the usage banner: one open request at a time, an Admin decides, and the recruiter can withdraw
// it. A declined request shows the Admin's reason until a new one is sent.
export function LimitRequestControls({ limit }: { limit: number }) {
  const t = useTranslations("qbank.limitRequests");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const requests = useLimitRequests();
  const latest = requests.data?.[0];
  const open = latest?.status === "pending" ? latest : undefined;
  const declined = latest?.status === "rejected" ? latest : undefined;
  const refresh = () =>
    void cache.invalidateQueries({ queryKey: limitRequestKeys.mine(user.id) });
  const cancel = useMutation({
    mutationFn: (id: string) => cancelLimitRequest(id),
    onSuccess: () => {
      refresh();
      gooeyToast.success(t("cancelled"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {open ? (
        <>
          <span className="text-xs text-muted-foreground tabular-nums">
            {t("pendingNote", { n: open.requested_value })}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 cursor-pointer"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate(open.id)}
          >
            {t("withdraw")}
          </Button>
        </>
      ) : (
        <RequestDialog limit={limit} onSent={refresh} />
      )}
      {declined && !open && (
        <p
          role="status"
          className="basis-full text-xs text-amber-800 dark:text-amber-200"
        >
          {declined.decision_note
            ? t("declinedNote", { note: declined.decision_note })
            : t("declinedNoNote")}
        </p>
      )}
    </div>
  );
}

function RequestDialog({
  limit,
  onSent,
}: {
  limit: number;
  onSent: () => void;
}) {
  const t = useTranslations("qbank.limitRequests");
  const errorMessage = useApiErrorMessage();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const n = Number(value);
  const valid =
    Number.isInteger(n) &&
    n > limit &&
    n <= 100000 &&
    reason.trim().length >= 3;
  const send = useMutation({
    mutationFn: () =>
      requestLimit({ key: KEY, value: n, reason: reason.trim() }),
    onSuccess: () => {
      setOpen(false);
      setValue("");
      setReason("");
      onSent();
      gooeyToast.success(t("sent"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="h-8 cursor-pointer gap-1.5 border-brand-primary/60 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground"
        >
          <Send className="size-3.5" aria-hidden />
          {t("ask")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !send.isPending) send.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("dialogTitle")}</DialogTitle>
            <DialogDescription>{t("dialogHint", { limit })}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="lr-want">{t("wanted")}</Label>
            <Input
              id="lr-want"
              type="number"
              min={limit + 1}
              max={100000}
              step={1}
              inputMode="numeric"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={String(limit + 100)}
            />
            {value !== "" && !(Number.isInteger(n) && n > limit) && (
              <p role="alert" className="text-xs text-destructive">
                {t("mustBeHigher", { limit })}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lr-why">{t("why")}</Label>
            <Textarea
              id="lr-why"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("whyPlaceholder")}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!valid || send.isPending}
              className="cursor-pointer bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
            >
              {t("send")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
