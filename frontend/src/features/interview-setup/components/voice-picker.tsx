"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Search, TriangleAlert } from "lucide-react";
import { PlaybackIcon } from "@/components/icons/playback-icon";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import { fetchVoicePreview, type Voice } from "../api/setup-catalog";

type PreviewState = {
  id: string | null;
  status: "idle" | "loading" | "playing" | "error";
};

// Plays one voice sample at a time. A sample never changes for a voice, so the audio of each voice is
// fetched once and kept as an object URL until the picker goes away. A newer click always wins: the
// token drops the answer of a click that has been replaced.
export function useVoicePreview() {
  const [state, setState] = useState<PreviewState>({
    id: null,
    status: "idle",
  });
  const urls = useRef(new Map<string, string>());
  const audio = useRef<HTMLAudioElement | null>(null);
  const request = useRef<AbortController | null>(null);
  const token = useRef(0);

  const stop = () => {
    token.current += 1;
    request.current?.abort();
    request.current = null;
    audio.current?.pause();
    audio.current = null;
    setState({ id: null, status: "idle" });
  };

  const toggle = async (id: string) => {
    if (state.id === id && state.status !== "error") {
      stop();
      return;
    }
    stop();
    const mine = token.current;
    setState({ id, status: "loading" });
    try {
      let url = urls.current.get(id);
      if (!url) {
        const controller = new AbortController();
        request.current = controller;
        const blob = await fetchVoicePreview(id, controller.signal);
        if (mine !== token.current) return;
        url = URL.createObjectURL(blob);
        urls.current.set(id, url);
      }
      const player = new Audio(url);
      audio.current = player;
      player.onended = () => {
        if (mine === token.current) setState({ id: null, status: "idle" });
      };
      player.onerror = () => {
        if (mine === token.current) setState({ id, status: "error" });
      };
      await player.play();
      if (mine === token.current) setState({ id, status: "playing" });
    } catch {
      if (mine === token.current) setState({ id, status: "error" });
    }
  };

  useEffect(() => {
    const keep = urls.current;
    return () => {
      token.current += 1;
      request.current?.abort();
      audio.current?.pause();
      for (const url of keep.values()) URL.revokeObjectURL(url);
      keep.clear();
    };
  }, []);

  return { state, toggle, stop };
}

function languageOf(voice: Voice) {
  return voice.locale?.split("-")[0]?.toLowerCase() || null;
}

// Lower case without accents, so "ha" finds "Hà" and a search is not case sensitive.
function searchable(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const cardClass =
  "group relative flex min-w-0 items-center gap-3 rounded-2xl border bg-card py-2 pr-2 pl-3 transition-[border-color,box-shadow] duration-(--duration-fast) hover:border-foreground/30 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-data-[state=checked]:border-workspace-accent has-data-[state=checked]:bg-workspace-accent/10 has-data-[state=checked]:shadow-[inset_0_0_0_1px_var(--color-workspace-accent),var(--card-shadow)] motion-reduce:transition-none shadow-card";

// Chooses a voice: search by name, narrow by language and gender, and hear a sample before choosing.
// Language and gender only appear when the catalog carries them; a voice synced before they were
// stored is listed under "Other" and still works.
export function VoicePicker({
  voices,
  value,
  onChange,
  describedBy,
}: {
  voices: Voice[];
  value: string;
  onChange: (id: string) => void;
  describedBy?: string;
}) {
  const t = useTranslations("candidate.setup.interviewer.voice");
  const { languageName } = useFormatters();
  const ids = useId();
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState<string | null>(null);
  const [gender, setGender] = useState<string | null>(null);
  const preview = useVoicePreview();
  const list = useRef<HTMLDivElement>(null);

  // A voice chosen earlier may sit below the fold of the list: bring it into view once, inside the list
  // only, so the page itself does not jump.
  useEffect(() => {
    const box = list.current;
    const chosen = box?.querySelector<HTMLElement>("[data-state=checked]");
    if (!box || !chosen) return;
    const offset =
      chosen.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTop += offset - (box.clientHeight - chosen.clientHeight) / 2;
  }, []);

  const languages = useMemo(() => {
    const seen = new Set<string>();
    let hasOther = false;
    for (const voice of voices) {
      const code = languageOf(voice);
      if (code) seen.add(code);
      else hasOther = true;
    }
    return {
      codes: [...seen].sort((a, b) => {
        const [nameA, nameB] = [languageName(a), languageName(b)];
        return nameA < nameB ? -1 : nameA > nameB ? 1 : 0;
      }),
      hasOther,
    };
  }, [voices, languageName]);
  const genders = useMemo(
    () =>
      [
        ...new Set(
          voices.flatMap((voice) =>
            voice.gender ? [voice.gender.toLowerCase()] : [],
          ),
        ),
      ].sort(),
    [voices],
  );

  const needle = searchable(query.trim());
  const shown = voices.filter((voice) => {
    if (needle && !searchable(voice.name).includes(needle)) return false;
    if (language !== null) {
      const code = languageOf(voice);
      if (language === "other" ? code !== null : code !== language)
        return false;
    }
    if (gender !== null && voice.gender?.toLowerCase() !== gender) return false;
    return true;
  });
  const filtered = needle !== "" || language !== null || gender !== null;
  const genderLabel = (key: string) =>
    key === "female" || key === "male" ? t(`gender.${key}`) : key;

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={t("search")}
          className="h-11 pl-9"
        />
      </div>

      {(languages.codes.length > 0 || genders.length > 0) && (
        <div className="space-y-2">
          {languages.codes.length + (languages.hasOther ? 1 : 0) > 1 && (
            <FilterRow label={t("filter.language")}>
              <FilterChip
                active={language === null}
                onClick={() => setLanguage(null)}
              >
                {t("filter.all")}
              </FilterChip>
              {languages.codes.map((code) => (
                <FilterChip
                  key={code}
                  active={language === code}
                  onClick={() => setLanguage(code)}
                >
                  {languageName(code)}
                </FilterChip>
              ))}
              {languages.hasOther && (
                <FilterChip
                  active={language === "other"}
                  onClick={() => setLanguage("other")}
                >
                  {t("filter.other")}
                </FilterChip>
              )}
            </FilterRow>
          )}
          {genders.length > 1 && (
            <FilterRow label={t("filter.gender")}>
              <FilterChip
                active={gender === null}
                onClick={() => setGender(null)}
              >
                {t("filter.all")}
              </FilterChip>
              {genders.map((key) => (
                <FilterChip
                  key={key}
                  active={gender === key}
                  onClick={() => setGender(key)}
                >
                  {genderLabel(key)}
                </FilterChip>
              ))}
            </FilterRow>
          )}
        </div>
      )}

      <p role="status" className="text-xs text-muted-foreground tabular-nums">
        {t("count", { shown: shown.length, total: voices.length })}
      </p>

      {shown.length === 0 ? (
        <EmptyState
          variant="dashed"
          isSearch
          title={t("noMatch")}
          description=""
          action={
            filtered
              ? {
                  label: t("clearFilters"),
                  variant: "outline",
                  onClick: () => {
                    setQuery("");
                    setLanguage(null);
                    setGender(null);
                  },
                }
              : undefined
          }
          className="min-h-40 p-6"
        />
      ) : (
        <RadioGroup
          ref={list}
          aria-label={t("label")}
          aria-describedby={describedBy}
          value={value}
          onValueChange={onChange}
          className="-m-1 grid max-h-[min(26rem,55vh)] grid-cols-1 gap-2 overflow-y-auto p-1 sm:grid-cols-2 lg:grid-cols-3"
        >
          {shown.map((voice) => {
            const meta = [
              voice.locale ? languageName(voice.locale) : null,
              voice.gender ? genderLabel(voice.gender.toLowerCase()) : null,
            ]
              .filter(Boolean)
              .join(" · ");
            const mine = preview.state.id === voice.id ? preview.state : null;
            const previewLabel =
              mine?.status === "playing"
                ? t("preview.stop", { name: voice.name })
                : mine?.status === "loading"
                  ? t("preview.loading", { name: voice.name })
                  : mine?.status === "error"
                    ? t("preview.error", { name: voice.name })
                    : t("preview.play", { name: voice.name });
            return (
              <div key={voice.id} className={cardClass}>
                <RadioGroupItem
                  id={`${ids}-${voice.id}`}
                  value={voice.id}
                  aria-label={voice.name}
                  className="z-10 bg-card data-checked:border-workspace-accent data-checked:bg-workspace-accent dark:data-checked:bg-workspace-accent"
                />
                <label
                  htmlFor={`${ids}-${voice.id}`}
                  className="flex min-w-0 flex-1 cursor-pointer flex-col py-1 after:absolute after:inset-0 after:content-['']"
                >
                  <span
                    className="truncate text-sm font-medium"
                    title={voice.name}
                  >
                    {voice.name}
                  </span>
                  {meta && (
                    <span className="truncate text-xs text-muted-foreground">
                      {meta}
                    </span>
                  )}
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "relative z-10 size-11 shrink-0 rounded-full",
                    mine?.status === "error" && "text-destructive",
                  )}
                  aria-label={previewLabel}
                  title={previewLabel}
                  aria-busy={mine?.status === "loading" || undefined}
                  onClick={() => void preview.toggle(voice.id)}
                >
                  <span
                    aria-hidden="true"
                    className="grid size-4 *:col-start-1 *:row-start-1"
                  >
                    <PlaybackIcon
                      icon={mine?.status === "playing" ? "stop" : "play"}
                      className={cn(
                        (mine?.status === "loading" ||
                          mine?.status === "error") &&
                          "invisible",
                      )}
                    />
                    {mine?.status === "loading" && (
                      <Loader2 className="size-4 motion-safe:animate-spin" />
                    )}
                    {mine?.status === "error" && (
                      <TriangleAlert className="size-4" />
                    )}
                  </span>
                </Button>
              </div>
            );
          })}
        </RadioGroup>
      )}
      <span role="alert" className="sr-only">
        {preview.state.status === "error" ? t("preview.errorAnnounce") : ""}
      </span>
    </div>
  );
}

function FilterRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-2"
    >
      <span className="w-full text-xs font-medium text-muted-foreground sm:w-20">
        {label}
      </span>
      {children}
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      aria-pressed={active}
      className={cn(
        "h-auto min-h-9 rounded-full px-3 whitespace-normal",
        active &&
          "border-workspace-accent/50 bg-workspace-accent/15 text-foreground hover:bg-workspace-accent/20 dark:bg-workspace-accent/20 dark:hover:bg-workspace-accent/25",
      )}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
