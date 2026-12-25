import { afterEach, describe, expect, it, vi } from "vitest";
import { getSupportEmail } from "@/config/env";

describe("getSupportEmail", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["help@example.com", "help@example.com"],
    [" help@example.com ", "help@example.com"],
    ["", undefined],
    ["not an address", undefined],
  ])("reads %j as %j", (value, expected) => {
    vi.stubEnv("SUPPORT_EMAIL", value);
    expect(getSupportEmail()).toBe(expected);
  });
});
