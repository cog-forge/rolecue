"use client";

import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { MotionStagger, MotionStaggerItem } from "@/components/motion";
import {
  adminCreateCustomField,
  adminCreateLabel,
  adminListCustomFields,
  adminListLabels,
  adminUpdateCustomField,
  adminDeleteCustomField,
  adminUpdateLabel,
  adminDeleteLabel,
} from "@/features/recruiter/question-bank-v2/api/qbank2";
import {
  FieldsManager,
  LabelsManager,
} from "@/features/recruiter/question-bank-v2/components/bank-settings";

// System labels and custom fields every recruiter sees (spec §3.2). Admins manage them here.
export function AdminQuestionBankSetup() {
  const t = useTranslations("qbank.admin");
  return (
    <section
      className="mx-auto w-full max-w-6xl min-w-0 space-y-6"
      aria-label={t("setupTitle")}
    >
      <PageHeader title={t("setupTitle")} description={t("setupDescription")} />
      <MotionStagger className="space-y-6">
        <MotionStaggerItem>
          <LabelsManager
            scope="system"
            api={{
              listLabels: adminListLabels,
              createLabel: adminCreateLabel,
              updateLabel: adminUpdateLabel,
              deleteLabel: adminDeleteLabel,
            }}
          />
        </MotionStaggerItem>
        <MotionStaggerItem>
          <FieldsManager
            scope="system"
            api={{
              list: adminListCustomFields,
              create: adminCreateCustomField,
              update: adminUpdateCustomField,
              remove: adminDeleteCustomField,
            }}
          />
        </MotionStaggerItem>
      </MotionStagger>
    </section>
  );
}
