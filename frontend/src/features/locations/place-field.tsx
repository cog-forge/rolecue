"use client";

import { useState, type RefCallback } from "react";
import { useTranslations } from "next-intl";
import { SearchSelect } from "@/components/ui/search-select";
import { LocationInput } from "./location-input";
import { findPlace, usePlaceOptions } from "./places";

const OTHER = "__other__";

/**
 * Where the job is: a listed place, or "Other" with its own text field. The value is always the plain text that is
 * stored. An address a posting already has shows under "Other", unchanged.
 */
export function PlaceField({
  ref,
  id,
  userId,
  value,
  onChange,
  onBlur,
  disabled,
  invalid,
  describedBy,
}: {
  /** The control to focus when the field is invalid: the list, or the text of "Other". */
  ref?: RefCallback<HTMLElement>;
  id: string;
  userId: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const t = useTranslations("common.places");
  const options = usePlaceOptions();
  const place = findPlace(value);
  const [choseOther, setChoseOther] = useState(false);
  const other = choseOther || (value.trim() !== "" && place === null);
  return (
    <div className="space-y-2">
      <SearchSelect
        ref={other ? undefined : ref}
        id={id}
        value={other ? OTHER : (place ?? undefined)}
        onChange={(next) => {
          setChoseOther(next === OTHER);
          if (next !== OTHER) onChange(next);
          else if (!other) onChange("");
        }}
        // Choosing "Other" is not the end of this field: its text is still to come.
        onBlur={other ? undefined : onBlur}
        options={[
          ...options,
          { value: OTHER, label: t("other"), alwaysShown: true },
        ]}
        placeholder={t("choose")}
        searchPlaceholder={t("search")}
        emptyText={t("noMatch")}
        invalid={invalid && !other}
        describedBy={other ? undefined : describedBy}
        disabled={disabled}
      />
      {other && (
        <LocationInput
          ref={ref}
          id={`${id}-other`}
          userId={userId}
          scope="job-postings"
          className="h-11 scroll-mb-32"
          autoFocus={choseOther}
          disabled={disabled}
          aria-label={t("otherLabel")}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          placeholder={t("otherPlaceholder")}
          value={value}
          onBlur={onBlur}
          onValueChange={onChange}
        />
      )}
    </div>
  );
}
