import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";
import { useServerFieldErrors } from "@/lib/forms/use-server-field-errors";
import { IntlWrapper } from "@tests/helpers/intl";

function invalid(fields: unknown[]) {
  return new AxiosError("failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "Bad Request",
    data: {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Backend English",
        details: { fields },
      },
    },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

function setup(locale: "en" | "vi" = "en") {
  return renderHook(() => useServerFieldErrors(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <IntlWrapper locale={locale}>{children}</IntlWrapper>
    ),
  });
}

describe("useServerFieldErrors", () => {
  it("keeps one message per field the API names, in the active language", () => {
    const { result } = setup("vi");
    let placed = false;
    act(() => {
      placed = result.current[1].capture(
        invalid([
          { field: "name", reason: "required" },
          { field: "description", reason: "too_long", params: { max: 2000 } },
        ]),
      );
    });
    expect(placed).toBe(true);
    expect(result.current[1].errors).toEqual({
      name: "Trường này là bắt buộc.",
      description: "Nhập tối đa 2.000 ký tự.",
    });
  });

  it("reports a field the form does not show, so the caller's banner names it", () => {
    const { result } = setup();
    let placed = true;
    act(() => {
      placed = result.current[1].capture(
        invalid([
          { field: "name", reason: "required" },
          { field: "mystery", reason: "invalid" },
        ]),
        { name: (issue) => (issue.field === "name" ? "name" : null) },
      );
    });
    expect(placed).toBe(false);
    expect(result.current[1].errors).toEqual({
      name: "This field is required.",
    });
  });

  it("clears one field after an edit, and all of them on a new submit", () => {
    const { result } = setup();
    act(() => {
      result.current[1].capture(
        invalid([
          { field: "name", reason: "required" },
          { field: "description", reason: "invalid" },
        ]),
      );
    });
    act(() => result.current[1].clear("name"));
    expect(Object.keys(result.current[1].errors)).toEqual(["description"]);
    act(() => result.current[1].clear());
    expect(result.current[1].errors).toEqual({});
  });

  it("finds nothing in a failure without fields, so the banner stays", () => {
    const { result } = setup();
    let placed = true;
    act(() => {
      placed = result.current[1].capture(new Error("offline"));
    });
    expect(placed).toBe(false);
    expect(result.current[1].errors).toEqual({});
  });
});
