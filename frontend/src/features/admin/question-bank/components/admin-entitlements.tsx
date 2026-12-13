"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { adminQuestionBankKeys } from "../api/keys";
import {
  adminGetDefinitions,
  adminGetPlans,
  adminSetDefault,
  adminSetPlan,
} from "@/features/recruiter/question-bank-v2/api/qbank2";
import type { EntitlementDefinition } from "@/features/recruiter/question-bank-v2/api/types";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";

const TIERS = [
  "starter",
  "growth",
  "enterprise",
  "scholarship",
  "vip",
] as const;

// System defaults and the plan matrix (spec §6.4). Account overrides live on each account's Limits tab.
export function AdminEntitlements() {
  const t = useTranslations("qbank.admin");
  const defs = useQuery({
    queryKey: adminQuestionBankKeys.entitlementDefinitions(),
    queryFn: () => adminGetDefinitions(),
  });
  const plans = useQuery({
    queryKey: adminQuestionBankKeys.entitlementPlans(),
    queryFn: () => adminGetPlans(),
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t("plansTitle")} description={t("plansDescription")} />
      {defs.isLoading || plans.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <Defaults defs={defs.data ?? []} />
          <Matrix defs={defs.data ?? []} plans={plans.data ?? {}} />
        </>
      )}
    </div>
  );
}

function parse(
  def: EntitlementDefinition,
  raw: string,
): number | boolean | null {
  if (def.value_type === "bool") return raw === "true";
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function Defaults({ defs }: { defs: EntitlementDefinition[] }) {
  const t = useTranslations("qbank.admin");
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const save = useMutation({
    mutationFn: ({ key, value }: { key: string; value: number | boolean }) =>
      adminSetDefault(key, value),
    onSuccess: () => {
      void cache.invalidateQueries({
        queryKey: adminQuestionBankKeys.entitlementDefinitions(),
      });
      gooeyToast.success(t("saved"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  return (
    <section
      className="space-y-3 rounded-xl border p-4"
      aria-labelledby="ent-defaults-h"
    >
      <div>
        <h2 id="ent-defaults-h" className="text-base font-semibold">
          {t("defaultsTitle")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("defaultsHint")}</p>
      </div>
      <ul className="divide-y rounded-lg border">
        {defs.map((d) => (
          <li
            key={d.key}
            className="flex flex-wrap items-center gap-3 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{d.description}</p>
              <code className="text-xs text-muted-foreground">{d.key}</code>
            </div>
            <Cell
              def={d}
              value={d.system_default}
              disabled={d.key === "qbank.max_active_questions"}
              onSave={(v) =>
                v !== null && save.mutate({ key: d.key, value: v })
              }
            />
            {d.key === "qbank.max_active_questions" && (
              <span className="text-xs text-muted-foreground">
                {t("editInBusinessSettings")}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Matrix({
  defs,
  plans,
}: {
  defs: EntitlementDefinition[];
  plans: Record<string, Record<string, number | boolean>>;
}) {
  const t = useTranslations("qbank.admin");
  const tTier = useTranslations("qbank.admin.tiers");
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const save = useMutation({
    mutationFn: ({
      tier,
      key,
      value,
    }: {
      tier: string;
      key: string;
      value: number | boolean | null;
    }) => adminSetPlan(tier, key, value),
    onSuccess: () => {
      void cache.invalidateQueries({
        queryKey: adminQuestionBankKeys.entitlementPlans(),
      });
      gooeyToast.success(t("saved"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  return (
    <section
      className="space-y-3 rounded-xl border p-4"
      aria-labelledby="ent-plans-h"
    >
      <div>
        <h2 id="ent-plans-h" className="text-base font-semibold">
          {t("matrixTitle")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("matrixHint")}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">{t("limit")}</th>
              {TIERS.map((tier) => (
                <th key={tier} className="px-2 py-2 font-medium">
                  {tTier(tier)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {defs.map((d) => (
              <tr key={d.key} className="border-b last:border-0">
                <td className="py-2 pr-3">
                  <div className="font-medium">{d.description}</div>
                  <code className="text-xs text-muted-foreground">{d.key}</code>
                </td>
                {TIERS.map((tier) => (
                  <td key={tier} className="px-2 py-2">
                    <Cell
                      def={d}
                      value={plans[tier]?.[d.key]}
                      placeholder={String(d.system_default)}
                      onSave={(v) =>
                        save.mutate({ tier, key: d.key, value: v })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Cell({
  def,
  value,
  placeholder,
  disabled,
  onSave,
}: {
  def: EntitlementDefinition;
  value: number | boolean | undefined;
  placeholder?: string;
  disabled?: boolean;
  onSave: (v: number | boolean | null) => void;
}) {
  const t = useTranslations("qbank.admin");
  const [draft, setDraft] = useState(value === undefined ? "" : String(value));
  const commit = () => {
    const current = value === undefined ? "" : String(value);
    if (draft === current) return;
    onSave(parse(def, draft));
  };
  if (def.value_type === "bool") {
    return (
      <select
        aria-label={def.key}
        disabled={disabled}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          onSave(e.target.value === "" ? null : e.target.value === "true");
        }}
        className="h-8 rounded-md border bg-background px-2 text-sm"
      >
        <option value="">
          {placeholder !== undefined ? t("inherit") : "—"}
        </option>
        <option value="true">{t("on")}</option>
        <option value="false">{t("off")}</option>
      </select>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <Input
        type="number"
        min={def.min_value ?? 0}
        max={def.max_value ?? undefined}
        aria-label={def.key}
        disabled={disabled}
        value={draft}
        placeholder={placeholder}
        className="h-8 w-24"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
      {placeholder !== undefined && draft !== "" && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("inherit")}
          onClick={() => {
            setDraft("");
            onSave(null);
          }}
        >
          ×
        </Button>
      )}
    </div>
  );
}
