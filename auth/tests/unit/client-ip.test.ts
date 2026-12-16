import { describe, expect, it } from "vitest";
import { clientIpFromForwardedFor } from "../../src/client-ip";

const proxies = ["10.0.0.0/8", "173.245.48.0/20", "2400:cb00::/32"];

describe("clientIpFromForwardedFor", () => {
  it("ignores a client-supplied left-most entry behind trusted proxies", () => {
    const header = "6.6.6.6, 203.0.113.7, 173.245.48.9, 10.1.2.3";
    expect(clientIpFromForwardedFor(header, proxies)).toBe("203.0.113.7");
  });

  it("returns undefined when every entry is a trusted proxy", () => {
    expect(
      clientIpFromForwardedFor("10.1.2.3, 10.4.5.6", proxies),
    ).toBeUndefined();
  });

  it("believes only a single-valued header when no proxy is trusted", () => {
    expect(clientIpFromForwardedFor("203.0.113.7")).toBe("203.0.113.7");
    expect(clientIpFromForwardedFor("6.6.6.6, 203.0.113.7")).toBeUndefined();
  });

  it("rejects values that are not addresses", () => {
    expect(clientIpFromForwardedFor("not-an-ip", proxies)).toBeUndefined();
    expect(clientIpFromForwardedFor("", proxies)).toBeUndefined();
    expect(clientIpFromForwardedFor(null, proxies)).toBeUndefined();
  });

  it("handles IPv6 clients", () => {
    expect(clientIpFromForwardedFor("2001:db8::1, 2400:cb00::5", proxies)).toBe(
      "2001:db8::1",
    );
  });
});
