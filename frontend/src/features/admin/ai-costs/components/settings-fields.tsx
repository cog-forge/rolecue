import { useId, type ComponentProps, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  useMutation,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { aiCostKey, costError } from "../api/ai-costs";
import { CostError, CostLoading } from "./cost-ui";

export function SettingField({
  label,
  error,
  hint,
  ...props
}: ComponentProps<typeof Input> & {
  label: string;
  error?: string;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        {...props}
        id={id}
        className="min-h-11 w-full"
        aria-invalid={Boolean(error)}
        aria-describedby={
          error ? id + "-error" : hint ? id + "-hint" : undefined
        }
      />
      {hint && (
        <p className="text-xs text-muted-foreground" id={id + "-hint"}>
          {hint}
        </p>
      )}
      {error && (
        <p className="text-xs text-destructive" id={id + "-error"}>
          {error}
        </p>
      )}
    </div>
  );
}

export function SettingSelect({
  label,
  options,
  value,
  onChange,
  onBlur,
  inputRef,
  error,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  inputRef: (node: HTMLButtonElement | null) => void;
  error?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          ref={inputRef}
          id={id}
          className="min-h-11 w-full"
          onBlur={onBlur}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? id + "-error" : undefined}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option.replaceAll("_", " ")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && (
        <p className="text-xs text-destructive" id={id + "-error"}>
          {error}
        </p>
      )}
    </div>
  );
}

export function useCostMutation<TInput, TResult>(
  mutationFn: (values: TInput) => Promise<TResult>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => client.invalidateQueries({ queryKey: aiCostKey }),
  });
}

export function MutationNotice({
  error,
  success,
}: {
  error: unknown;
  success?: ReactNode;
}) {
  const t = useTranslations("admin.aiCosts.settings");
  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {costError(error, t("saveError"))}
      </p>
    );
  return (
    <div role="status" className="text-sm font-medium">
      {success}
    </div>
  );
}

export function SettingsData<T>({
  query,
  label,
  children,
}: {
  query: UseQueryResult<T>;
  label: string;
  children: (data: T) => ReactNode;
}) {
  const t = useTranslations("admin.aiCosts.settings");
  if (query.isPending)
    return <CostLoading label={t("loading", { label })} className="h-14" />;
  if (query.isError)
    return (
      <CostError
        title={t("loadError", { label })}
        retry={() => void query.refetch()}
      />
    );
  return children(query.data);
}
