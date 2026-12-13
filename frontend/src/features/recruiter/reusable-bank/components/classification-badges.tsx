"use client";

import { OptionChip } from "@/features/recruiter/question-bank-v2/components/option-chip";
import { useBankOptions } from "@/features/recruiter/question-bank-v2/hooks/use-bank-options";

/** The question type and difficulty of a bank question in the colours and names the account configured. */
export function ClassificationBadges({
  questionType,
  difficulty,
}: {
  questionType: string | null | undefined;
  difficulty: string | null | undefined;
}) {
  const bank = useBankOptions();
  return (
    <>
      {questionType && (
        <OptionChip
          name={bank.label("question_type", questionType)}
          color={bank.color("question_type", questionType)}
        />
      )}
      {difficulty && (
        <OptionChip
          name={bank.label("difficulty", difficulty)}
          color={bank.color("difficulty", difficulty)}
        />
      )}
    </>
  );
}
