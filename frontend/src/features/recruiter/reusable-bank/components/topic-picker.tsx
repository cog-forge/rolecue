"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, FolderTree, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { QuestionTopic } from "../schemas/reusable-bank-schema";
import { topicDotClass, topicPillClass } from "../utils/badge-styles";

type TopicPickerProps = {
  topics: QuestionTopic[];
  /** Selection mode: "id" returns topic.id; "path" returns topic.path (hierarchical filter). */
  mode: "id" | "path";
  value: string | null;
  onChange: (next: string | null) => void;
  placeholder: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  allowDomainSelection?: boolean;
  showCounts?: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
};

type TreeNode = {
  topic: QuestionTopic;
  children: TreeNode[];
};

export function TopicPicker({
  topics,
  mode,
  value,
  onChange,
  placeholder,
  searchPlaceholder,
  emptyLabel,
  allowDomainSelection = true,
  showCounts = false,
  disabled = false,
  compact = false,
  className,
}: TopicPickerProps) {
  const t = useTranslations("qbank.topicPicker");
  const resolvedSearchPlaceholder = searchPlaceholder ?? t("searchPlaceholder");
  const resolvedEmptyLabel = emptyLabel ?? t("emptyLabel");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const byId = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);

  // Build recursive tree filtered by search query (keeping matching nodes + all their ancestors & descendants).
  const roots = useMemo<TreeNode[]>(() => {
    const q = query.trim().toLowerCase();
    const childrenMap = new Map<string | null, QuestionTopic[]>();
    for (const t of topics) {
      const key = t.parent_id ?? null;
      const list = childrenMap.get(key) ?? [];
      list.push(t);
      childrenMap.set(key, list);
    }

    const build = (
      parentId: string | null,
      ancestorMatched: boolean,
    ): TreeNode[] => {
      const list = childrenMap.get(parentId) ?? [];
      const out: TreeNode[] = [];
      for (const topic of list) {
        const selfMatches = !q || topic.name.toLowerCase().includes(q);
        const childNodes = build(topic.id, ancestorMatched || selfMatches);
        if (ancestorMatched || selfMatches || childNodes.length > 0) {
          out.push({ topic, children: childNodes });
        }
      }
      return out;
    };

    return build(null, false);
  }, [topics, query]);

  const selectedTopic = useMemo(() => {
    if (!value) return null;
    return (
      topics.find((t) => (mode === "id" ? t.id === value : t.path === value)) ??
      null
    );
  }, [topics, mode, value]);

  // Walk parent_id chain to build full breadcrumb: Domain › Subtopic › Sub-subtopic...
  const selectedLabel = useMemo(() => {
    if (!selectedTopic) return null;
    const parts: string[] = [];
    let cur: QuestionTopic | undefined = selectedTopic;
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      parts.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return parts.join(" › ");
  }, [selectedTopic, byId]);

  const pick = (next: string | null) => {
    onChange(next);
    setOpen(false);
    setQuery("");
  };

  const renderBranch = (nodes: TreeNode[], depth: number) =>
    nodes.map((node) => {
      const { topic, children } = node;
      const nodeVal = mode === "id" ? topic.id : topic.path;
      const isSelected = value === nodeVal;
      const isRoot = depth === 0;
      const clickable = !isRoot || allowDomainSelection;

      const row = clickable ? (
        <button
          type="button"
          onClick={() => pick(nodeVal)}
          className={cn(
            "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted",
            isRoot
              ? "text-xs font-semibold text-muted-foreground hover:text-foreground"
              : "text-xs text-foreground/90",
            isSelected && "bg-muted/85 font-semibold text-foreground",
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {isRoot && (
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  topicDotClass(topic.path),
                )}
              />
            )}
            <span className="truncate">{topic.name}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {showCounts && topic.question_count > 0 && (
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {topic.question_count}
              </span>
            )}
            {isSelected && (
              <Check className="size-3.5 text-brand-primary-ink" />
            )}
          </span>
        </button>
      ) : (
        <div className="px-2 py-1 text-xs font-semibold text-muted-foreground">
          {topic.name}
        </div>
      );

      if (isRoot) {
        return (
          <div key={topic.id} className="space-y-0.5">
            {row}
            {children.length > 0 && (
              <div className="ml-3 border-l border-border/75">
                {renderBranch(children, depth + 1)}
              </div>
            )}
          </div>
        );
      }

      return (
        <div key={topic.id} className="relative pl-3">
          <span
            aria-hidden
            className="pointer-events-none absolute top-3.5 left-0 h-px w-2.5 bg-border/75"
          />
          {row}
          {children.length > 0 && (
            <div className="ml-3 border-l border-border/75">
              {renderBranch(children, depth + 1)}
            </div>
          )}
        </div>
      );
    });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={selectedLabel ?? placeholder}
          disabled={disabled}
          className={cn(
            "justify-between gap-2 font-medium",
            compact ? "h-7 rounded-full px-2.5 text-xs" : "h-9 px-3 text-sm",
            selectedTopic
              ? topicPillClass(selectedTopic.path)
              : "border-dashed border-muted-foreground/40 text-muted-foreground",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {selectedTopic ? (
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  topicDotClass(selectedTopic.path),
                )}
              />
            ) : (
              <FolderTree
                className={cn(
                  "shrink-0 opacity-70",
                  compact ? "size-3" : "size-3.5",
                )}
                aria-hidden
              />
            )}
            <span className="truncate">{selectedLabel ?? placeholder}</span>
          </span>
          <ChevronDown
            className="size-3.5 shrink-0 opacity-50"
            aria-hidden
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 p-0"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="flex items-center gap-1.5 border-b px-2.5 py-2">
          <Search
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={resolvedSearchPlaceholder}
            className="h-7 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="rounded p-0.5 text-muted-foreground hover:text-foreground"
              aria-label={t("clearSearch")}
            >
              <X className="size-3" />
            </button>
          )}
        </div>

        <div
          className="sidebar-scroll max-h-72 overflow-y-auto overscroll-contain p-1.5"
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => pick(null)}
            className={cn(
              "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted",
              value === null && "bg-muted/70 font-medium text-foreground",
            )}
          >
            <span>{placeholder}</span>
            {value === null && (
              <Check className="size-3.5 text-brand-primary-ink" />
            )}
          </button>

          {roots.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted-foreground">
              {resolvedEmptyLabel}
            </p>
          ) : (
            <div className="mt-1.5 space-y-2">{renderBranch(roots, 0)}</div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
