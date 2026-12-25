import { describe, expect, it } from "vitest";
import { webUrl } from "@/features/admin/moderation/utils/web-url";

describe("webUrl", () => {
  it("accepts only http and https addresses", () => {
    expect(webUrl("https://cogforge.example/jobs")?.href).toBe(
      "https://cogforge.example/jobs",
    );
    expect(webUrl("http://cogforge.example")?.href).toBe(
      "http://cogforge.example/",
    );
    for (const value of [
      "javascript:alert(1)",
      "ftp://cogforge.example",
      "cogforge.example",
      "",
    ])
      expect(webUrl(value)).toBeNull();
  });
});
