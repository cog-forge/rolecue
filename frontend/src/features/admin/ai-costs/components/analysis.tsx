import { useId, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ChartPie,
  Download,
  Filter,
  Phone,
  Wallet,
} from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SectionHeading } from "@/components/ui/section-heading";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { aiCosts, costError, exportCosts } from "../api/ai-costs";
import { dayMs, monthStart, utcDay, utcTime } from "../lib/dates";
import {
  formatBreakdownKey,
  formatProviderLabel,
  formatTaskLabel,
} from "../lib/labels";
import type { Currency } from "../lib/money";
import type {
  BucketSize,
  CallItem,
  CostFilter,
  GroupBy,
} from "../schemas/ai-costs-schema";
import {
  CallDetailSheet,
  CallStatusBadge,
  CallCost,
} from "./call-detail-sheet";
import {
  Comparison,
  CostError,
  CostLoading,
  CostTable,
  Money,
} from "./cost-ui";
import { SpendChart } from "./spend-chart";

const groupLabels = {
  provider: "Provider",
  model: "Model / deployment",
  task: "Task",
  interview: "Interview",
  meter: "Meter",
} satisfies Record<GroupBy, string>;
const periods = {
  today: "Today",
  week: "Last 7 days",
  month: "This month",
  custom: "Custom range",
};
type Period = keyof typeof periods;
type Draft = {
  period: Period;
  from: string;
  to: string;
  provider: string;
  model: string;
  task: string;
  interview_id: string;
};

const filterFields = {
  provider: "Provider",
  model: "Model / deployment",
  task: "Task",
  interview_id: "Interview ID",
} as const;

const ALL_OPTIONS = "__all__";

function facetOptions(keys: string[] | undefined, current: string) {
  const options = new Set((keys ?? []).filter(Boolean));
  if (current) options.add(current);
  return [...options].sort((a, b) => a.localeCompare(b));
}

export function presetRange(
  period: Exclude<Period, "custom">,
  now = new Date(),
) {
  return {
    from:
      period === "today"
        ? utcDay(now)
        : period === "week"
          ? utcDay(Date.parse(utcDay(now)) - 6 * dayMs)
          : monthStart(now),
    to: now.toISOString(),
  };
}

function customRange(from: string, to: string, now = new Date()) {
  if (
    !z.iso.date().safeParse(from).success ||
    !z.iso.date().safeParse(to).success
  )
    return null;
  if (
    to < from ||
    to > utcDay(now) ||
    Date.parse(to) - Date.parse(from) >= 366 * dayMs
  )
    return null;
  return {
    from,
    to:
      to === utcDay(now)
        ? now.toISOString()
        : new Date(Date.parse(to) + dayMs).toISOString(),
  };
}

function initialDraft(from?: string, to?: string, task = ""): Draft {
  const valid = from && to && customRange(from, to);
  return {
    period: valid ? "custom" : "month",
    from: valid ? from : "",
    to: valid ? to : "",
    provider: "",
    model: "",
    task,
    interview_id: "",
  };
}

export function Analysis({
  currency,
  from,
  to,
  task,
}: {
  currency: Currency;
  from?: string;
  to?: string;
  task?: string;
}) {
  const [today] = useState(() => utcDay(Date.now()));
  const [draft, setDraft] = useState(() => initialDraft(from, to, task));
  const [filter, setFilter] = useState<CostFilter>(() => ({
    ...(customRange(draft.from, draft.to) ?? presetRange("month")),
    task: draft.task || undefined,
  }));
  const [invalid, setInvalid] = useState("");
  const [group, setGroup] = useState<GroupBy>("provider");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const dialogTrigger = useRef<HTMLButtonElement>(null);
  const fieldPrefix = useId();
  const summaryQuery = useQuery(aiCosts.summary(filter));
  const breakdown = useQuery(aiCosts.breakdown(filter, group));
  const calls = useQuery(aiCosts.calls(filter, page));
  // Provider, model and task are picked from what was actually called in the
  // chosen period, so nobody has to guess the exact names.
  const facetRange = { from: filter.from, to: filter.to };
  const facets = {
    provider: useQuery(aiCosts.breakdown(facetRange, "provider")),
    model: useQuery(aiCosts.breakdown(facetRange, "model")),
    task: useQuery(aiCosts.breakdown(facetRange, "task")),
  };
  const summary = summaryQuery.data;
  const csv = useMutation({ mutationFn: exportCosts });

  function changeFilter(next: CostFilter) {
    csv.reset();
    setInvalid("");
    setFilter(next);
    setPage(1);
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const range =
      draft.period === "custom"
        ? customRange(draft.from, draft.to)
        : presetRange(draft.period);
    if (!range) {
      setInvalid(
        "Choose a UTC date range ending today or earlier, up to 366 days.",
      );
      return;
    }
    const interview = draft.interview_id.trim();
    if (interview && !z.guid().safeParse(interview).success) {
      setInvalid("Enter a valid interview ID.");
      return;
    }
    changeFilter({
      ...range,
      provider: draft.provider.trim() || undefined,
      model: draft.model.trim() || undefined,
      task: draft.task.trim() || undefined,
      interview_id: interview || undefined,
    });
  }

  function drillInto(key: string) {
    if (group === "meter" || !key) return;
    const field = group === "interview" ? "interview_id" : group;
    setDraft({ ...draft, [field]: key });
    changeFilter({ ...filter, [field]: key });
  }

  function drillPeriod(start: string, size: BucketSize) {
    if (!filter.from || !filter.to) return;
    const since = Math.max(Date.parse(start), Date.parse(filter.from));
    const until = Math.min(
      Date.parse(start) + (size === "week" ? 7 : 1) * dayMs,
      Date.parse(filter.to),
    );
    setDraft({
      ...draft,
      period: "custom",
      from: utcDay(since),
      to: utcDay(until - 1),
    });
    changeFilter({
      ...filter,
      from: new Date(since).toISOString(),
      to: new Date(until).toISOString(),
    });
  }

  const pageData = calls.data;
  const maxPage = pageData
    ? Math.max(1, Math.ceil(pageData.total / pageData.page_size))
    : 1;
  const operationCounts = new Map<string, number>();
  pageData?.items.forEach(({ operation_id }) =>
    operationCounts.set(
      operation_id,
      (operationCounts.get(operation_id) ?? 0) + 1,
    ),
  );

  return (
    <div className="grid min-w-0 gap-4 sm:gap-5">
      <Card className="min-w-0 gap-4">
        <CardHeader>
          <SectionHeading
            icon={Filter}
            title="Report filters"
            hint="Choose which provider calls to include. Dates use UTC."
          />
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
            onSubmit={apply}
          >
            <div className="min-w-0 space-y-2">
              <Label htmlFor={fieldPrefix + "period"}>Time range</Label>
              <Select
                value={draft.period}
                onValueChange={(value) => {
                  if (
                    value === "today" ||
                    value === "week" ||
                    value === "month" ||
                    value === "custom"
                  )
                    setDraft({ ...draft, period: value });
                }}
              >
                <SelectTrigger
                  id={fieldPrefix + "period"}
                  className="min-h-11 w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(periods).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {draft.period === "custom" &&
              (["from", "to"] as const).map((field) => (
                <div className="min-w-0 space-y-2" key={field}>
                  <Label htmlFor={fieldPrefix + field}>
                    {field === "from"
                      ? "Start date (UTC)"
                      : "End date (UTC, inclusive)"}
                  </Label>
                  <Input
                    id={fieldPrefix + field}
                    className="min-h-11 w-full"
                    type="date"
                    value={draft[field]}
                    max={today}
                    required
                    onChange={(event) =>
                      setDraft({ ...draft, [field]: event.target.value })
                    }
                  />
                </div>
              ))}
            {(Object.keys(filterFields) as (keyof typeof filterFields)[]).map(
              (field) => (
                <div className="min-w-0 space-y-2" key={field}>
                  <Label htmlFor={fieldPrefix + field}>
                    {filterFields[field]}
                  </Label>
                  {field === "provider" || field === "model" ? (
                    <Select
                      value={draft[field] || ALL_OPTIONS}
                      onValueChange={(value) =>
                        setDraft({
                          ...draft,
                          [field]: value === ALL_OPTIONS ? "" : value,
                        })
                      }
                    >
                      <SelectTrigger
                        id={fieldPrefix + field}
                        className="min-h-11 w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL_OPTIONS}>All</SelectItem>
                        {facetOptions(
                          facets[field].data?.rows.map((row) => row.key),
                          draft[field],
                        ).map((option) => (
                          <SelectItem key={option} value={option}>
                            {field === "provider"
                              ? formatProviderLabel(option)
                              : option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : field === "task" ? (
                    <>
                      <Input
                        id={fieldPrefix + field}
                        type="search"
                        list={fieldPrefix + "task-options"}
                        className="min-h-11 w-full"
                        value={draft.task}
                        placeholder="Search task (e.g. video_analysis)"
                        onChange={(event) =>
                          setDraft({ ...draft, task: event.target.value })
                        }
                      />
                      <datalist id={fieldPrefix + "task-options"}>
                        {facetOptions(
                          facets.task.data?.rows.map((row) => row.key),
                          draft.task,
                        ).map((option) => (
                          <option key={option} value={option} />
                        ))}
                      </datalist>
                    </>
                  ) : (
                    <Input
                      id={fieldPrefix + field}
                      className="min-h-11 w-full"
                      value={draft[field]}
                      placeholder="Any interview"
                      onChange={(event) =>
                        setDraft({ ...draft, [field]: event.target.value })
                      }
                    />
                  )}
                </div>
              ),
            )}
            <div className="col-span-full flex flex-wrap items-end gap-2">
              <Button type="submit" className="min-h-11">
                Apply filters
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11"
                onClick={() => {
                  setDraft(initialDraft());
                  changeFilter(presetRange("month"));
                }}
              >
                Reset filters
              </Button>
            </div>
          </form>
          {invalid && (
            <p role="alert" className="text-sm text-destructive">
              {invalid}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p className="text-xs text-muted-foreground">
              {filter.from && filter.to && (
                <>
                  Showing {utcTime(new Date(filter.from).toISOString())} to{" "}
                  {utcTime(filter.to)}
                </>
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={csv.isPending}
              onClick={() => csv.mutate(filter)}
            >
              <Download aria-hidden />
              {csv.isPending ? "Exporting…" : "Export CSV"}
            </Button>
          </div>
          {csv.isError && (
            <p role="alert" className="text-sm text-destructive">
              {costError(csv.error, "Couldn’t export the calls. Try again.")}
            </p>
          )}
        </CardContent>
      </Card>
      {summaryQuery.isPending && <CostLoading label="Loading filtered spend" />}
      {summaryQuery.isError && (
        <CostError
          title="Couldn’t load filtered spend"
          retry={() => void summaryQuery.refetch()}
        />
      )}
      {summary && (
        <>
          <Card className="min-w-0 gap-2 py-4">
            <CardContent className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Wallet className="size-4" aria-hidden />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    Recorded spend in this range
                  </p>
                  <p className="text-xl font-semibold tracking-tight">
                    {summary.counts.calls === 0 ? (
                      "No matching AI calls"
                    ) : Number(summary.total_usd) === 0 &&
                      summary.counts.pending +
                        summary.counts.unknown +
                        summary.counts.missing_usage +
                        summary.counts.unpriced >
                        0 ? (
                      "No priced spend recorded"
                    ) : (
                      <Money
                        usd={summary.total_usd}
                        vnd={summary.total_vnd}
                        currency={currency}
                        both
                      />
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
                <Comparison summary={summary} />
                {summary.top_driver && (
                  <span>
                    Top driver:{" "}
                    <strong className="font-medium text-foreground">
                      {formatBreakdownKey(
                        summary.top_driver.kind,
                        summary.top_driver.key,
                      )}
                    </strong>{" "}
                    (+
                    <Money usd={summary.top_driver.delta_usd} />)
                  </span>
                )}
              </div>
            </CardContent>
          </Card>
          {summary.counts.calls > 0 && (
            <SpendChart
              filter={filter}
              summary={summary}
              currency={currency}
              onPeriod={drillPeriod}
            />
          )}
        </>
      )}
      <Card className="min-w-0">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <SectionHeading
            icon={ChartPie}
            title="Cost breakdown"
            hint="Ranked by recorded USD spend."
          />
          <Select
            value={group}
            onValueChange={(value) => {
              if (
                value === "provider" ||
                value === "model" ||
                value === "task" ||
                value === "interview" ||
                value === "meter"
              )
                setGroup(value);
            }}
          >
            <SelectTrigger
              className="min-h-11 w-full sm:w-auto"
              aria-label="Group costs by"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(groupLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  By {label.toLowerCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          {breakdown.isPending && (
            <CostLoading label="Loading cost breakdown" />
          )}
          {breakdown.isError && (
            <CostError
              title="Couldn’t load the cost breakdown"
              retry={() => void breakdown.refetch()}
            />
          )}
          {breakdown.data && (
            <CostTable
              label="Cost breakdown"
              headers={[
                groupLabels[group],
                "Recorded spend",
                "Calls",
                ...(group === "meter" ? ["Quantity"] : []),
              ]}
              empty="No costs match these filters."
              emptyAction={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDraft(initialDraft());
                    changeFilter(presetRange("month"));
                  }}
                >
                  Reset filters
                </Button>
              }
              rows={breakdown.data.rows.map((row) => ({
                key: row.key,
                cells: [
                  group !== "meter" && row.key ? (
                    <Button
                      variant="link"
                      className="h-auto min-h-11 whitespace-normal px-0 text-left [overflow-wrap:anywhere]"
                      onClick={() => drillInto(row.key)}
                    >
                      {formatBreakdownKey(group, row.key)}
                      <ArrowRight aria-hidden />
                    </Button>
                  ) : (
                    formatBreakdownKey(group, row.key) || "No interview"
                  ),
                  <Money
                    key="cost"
                    usd={
                      Number(row.usd) === 0 && row.unknown + row.unpriced > 0
                        ? null
                        : row.usd
                    }
                    vnd={row.vnd}
                    currency={currency}
                  />,
                  row.calls,
                  ...(group === "meter" ? [row.quantity] : []),
                ],
              }))}
            />
          )}
        </CardContent>
      </Card>
      <Card className="min-w-0">
        <CardHeader>
          <SectionHeading
            icon={Phone}
            title="Provider calls"
            hint="Retries and fallbacks share an operation ID. Each row is one attempt."
          />
        </CardHeader>
        <CardContent className="space-y-3">
          {calls.isPending && <CostLoading label="Loading provider calls" />}
          {calls.isError && (
            <CostError
              title="Couldn’t load provider calls"
              retry={() => void calls.refetch()}
            />
          )}
          {pageData && (
            <>
              <CostTable
                label="Provider calls"
                headers={[
                  "Provider / model",
                  "Sent (UTC)",
                  "Task / operation",
                  "Status",
                  "Recorded spend",
                ]}
                empty="No provider calls match these filters."
                emptyAction={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDraft(initialDraft());
                      changeFilter(presetRange("month"));
                    }}
                  >
                    Reset filters
                  </Button>
                }
                rows={pageData.items.map((call: CallItem) => ({
                  key: call.id,
                  cells: [
                    <Button
                      key="open"
                      variant="link"
                      aria-label={`${formatProviderLabel(call.provider)} ${call.model} — View call at ${utcTime(call.sent_at)}`}
                      className="h-auto min-h-11 gap-1.5 whitespace-normal px-0 text-left [overflow-wrap:anywhere]"
                      onClick={(event) => {
                        dialogTrigger.current = event.currentTarget;
                        setSelected(call.id);
                      }}
                    >
                      <span>
                        {formatProviderLabel(call.provider)}
                        <span className="block text-xs text-muted-foreground">
                          {call.model}
                        </span>
                      </span>
                      <ArrowRight aria-hidden />
                    </Button>,
                    utcTime(call.sent_at),
                    <div key="operation">
                      {formatTaskLabel(call.task)}
                      <p className="font-mono text-xs text-muted-foreground">
                        {call.operation_id}
                      </p>
                      {(operationCounts.get(call.operation_id) ?? 0) > 1 && (
                        <p className="text-xs font-medium">
                          {operationCounts.get(call.operation_id)} attempts on
                          this page
                        </p>
                      )}
                    </div>,
                    <CallStatusBadge key="status" call={call} />,
                    <CallCost key="amount" call={call} currency={currency} />,
                  ],
                }))}
              />
              {maxPage > 1 && (
                <nav
                  aria-label="Provider calls pages"
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <p className="text-xs text-muted-foreground">
                    Page {page} of {maxPage} · {pageData.total} calls
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="min-h-11"
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-11"
                      disabled={page >= maxPage}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </nav>
              )}
            </>
          )}
        </CardContent>
      </Card>
      <CallDetailSheet
        id={selected}
        currency={currency}
        onClose={() => setSelected(null)}
        restoreFocus={() => dialogTrigger.current?.focus()}
      />
    </div>
  );
}
