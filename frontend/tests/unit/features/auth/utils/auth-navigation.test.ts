import { describe, expect, it } from "vitest";
import {
  challengeDestination,
  reauthenticationHref,
  securityReturnTo,
  sessionExpiredHref,
  signedInDestination,
  workspaceReturnTo,
} from "@/features/auth/utils/auth-navigation";

describe("auth navigation", () => {
  it.each([
    ["/settings", "/settings"],
    ["/dashboard", undefined],
    ["https://example.com/settings", undefined],
    ["//example.com", undefined],
    [["/settings"], undefined],
    [undefined, undefined],
  ])(
    "allows only the security screen as a return target (%j)",
    (value, expected) => {
      expect(securityReturnTo(value)).toBe(expected);
    },
  );

  it("sends each role home unless returning to security", () => {
    expect(signedInDestination("admin")).toBe(
      "/admin/dashboard?auth=signed-in",
    );
    expect(signedInDestination("recruiter")).toBe(
      "/recruiter/dashboard?auth=signed-in",
    );
    expect(signedInDestination("candidate")).toBe("/dashboard?auth=signed-in");
    expect(signedInDestination("candidate", "/settings")).toBe(
      "/settings?auth=signed-in",
    );
    expect(signedInDestination("candidate", "https://evil.example")).toBe(
      "/dashboard?auth=signed-in",
    );
  });

  it("keeps the security return target through the challenge and reauthentication", () => {
    expect(challengeDestination("/settings")).toBe(
      "/two-factor?returnTo=%2Fsettings",
    );
    expect(challengeDestination("/elsewhere")).toBe("/two-factor");
    expect(reauthenticationHref("/settings")).toBe(
      "/login?returnTo=%2Fsettings",
    );
    expect(reauthenticationHref()).toBe("/login");
  });

  it("preserves safe workspace deep links with query parameters and rejects external URLs", () => {
    expect(workspaceReturnTo("/applications/app-1?tab=status")).toBe(
      "/applications/app-1?tab=status",
    );
    expect(
      workspaceReturnTo("/recruiter/job-postings/jp-1?auth=signed-in"),
    ).toBe("/recruiter/job-postings/jp-1");
    expect(workspaceReturnTo("//evil.example/applications/1")).toBeUndefined();
    expect(workspaceReturnTo("https://evil.example/dashboard")).toBeUndefined();
    expect(workspaceReturnTo("/login")).toBeUndefined();
    expect(
      signedInDestination("candidate", "/applications/app-1?tab=status"),
    ).toBe("/applications/app-1?tab=status&auth=signed-in");
    expect(challengeDestination("/applications/app-1")).toBe(
      "/two-factor?returnTo=%2Fapplications%2Fapp-1",
    );
    expect(sessionExpiredHref("/applications/app-1", "?tab=status")).toBe(
      "/login?session=ended&returnTo=%2Fapplications%2Fapp-1%3Ftab%3Dstatus",
    );
    expect(sessionExpiredHref("/dashboard")).toBe("/login?session=ended");
  });
});
