"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { suggestRql } from "../api/qbank2";

type Suggestion = { text: string; kind: string; detail?: string };

// RQL editor: free text with server-side autocomplete at the caret and positioned error messages.
export function RqlEditor({
  value,
  onChange,
  onRun,
  error,
  running,
}: {
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  error: string | null;
  running: boolean;
}) {
  const t = useTranslations("qbank.rql");
  const ref = useRef<HTMLTextAreaElement>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [caret, setCaret] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const id = setTimeout(() => {
      suggestRql(value, caret, controller.signal)
        .then(setSuggestions)
        .catch(() => setSuggestions([]));
    }, 150);
    return () => {
      clearTimeout(id);
      controller.abort();
    };
  }, [value, caret]);

  const accept = (s: Suggestion) => {
    const el = ref.current;
    const pos = el?.selectionStart ?? value.length;
    const before = value.slice(0, pos);
    const after = value.slice(pos);
    const start = before.search(/[^\s(,]*$/);
    const next = `${before.slice(0, start)}${s.text} ${after}`;
    onChange(next);
    const newPos = start + s.text.length + 1;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(newPos, newPos);
      setCaret(newPos);
    });
  };

  return (
    <div className="space-y-2">
      <Textarea
        ref={ref}
        value={value}
        rows={2}
        spellCheck={false}
        aria-label={t("label")}
        aria-invalid={!!error}
        placeholder={t("placeholder")}
        className="font-mono text-sm"
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            onRun();
          }
        }}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {suggestions.slice(0, 12).map((s) => (
          <button
            key={`${s.kind}:${s.text}`}
            type="button"
            onClick={() => accept(s)}
            title={s.detail}
            className="rounded-md border bg-muted/50 px-2 py-0.5 font-mono text-xs hover:bg-muted"
          >
            {s.text}
          </button>
        ))}
        <Button size="sm" className="ml-auto h-8 gap-1.5" onClick={onRun} disabled={running}>
          <Play className="size-3.5" aria-hidden />
          {t("run")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
