"use client";

import { HexColorInput, HexColorPicker } from "react-colorful";
import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { isHexColor, LABEL_COLORS, PALETTE_HEX, toHex } from "../utils/colors";

// Colour input: preset swatches for speed plus a full picker and a hex box (accepts fff or ffffff, with or
// without #). The stored value is a palette name or lower-case #rrggbb.
export function ColorField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const t = useTranslations("qbank.colors");
  const hex = toHex(value);
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="flex h-9 w-36 cursor-pointer items-center gap-2 rounded-md border bg-background px-2 text-sm shadow-xs transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <span
              className="size-5 rounded-full ring-1 ring-black/10 ring-inset dark:ring-white/20"
              style={{ backgroundColor: hex }}
              aria-hidden
            />
            <span className="font-mono text-xs uppercase">{hex}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 space-y-3 p-3">
          <HexColorPicker
            color={hex}
            onChange={(c) => onChange(c.toLowerCase())}
            className="!w-full"
          />
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">#</span>
            <HexColorInput
              color={hex}
              onChange={(c) => onChange(c.toLowerCase())}
              aria-label={t("hex")}
              className="h-8 w-full rounded-md border bg-background px-2 font-mono text-sm uppercase focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            />
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={t("presets")}
          >
            {LABEL_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                title={t(c)}
                aria-label={t(c)}
                onClick={() => onChange(c)}
                className={cn(
                  "size-6 cursor-pointer rounded-full ring-offset-2 ring-offset-popover transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  value === c && !isHexColor(value) && "ring-2 ring-foreground",
                )}
                style={{ backgroundColor: PALETTE_HEX[c] }}
              />
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
