import { BlockList, isIP } from "node:net";

const ADDRESS_SHAPE = /^[0-9a-fA-F:.]{2,45}$/;

function trustedList(trustedProxies: readonly string[]) {
  const list = new BlockList();
  for (const entry of trustedProxies) {
    const [address = "", prefix] = entry.split("/");
    const family = isIP(address) === 6 ? "ipv6" : "ipv4";
    if (prefix === undefined) list.addAddress(address, family);
    else list.addSubnet(address, Number(prefix), family);
  }
  return list;
}

// Resolves the client address of an X-Forwarded-For chain the same way the rate limiter does: every proxy
// appends the address it received the request from, so a client-supplied value sits to the LEFT of the real
// one. With trusted proxies, entries are dropped from the right while they are proxies and the next one is
// the client. Without any, only a single-valued header is believed, because a longer chain cannot be
// attributed. The left-most entry is never used: it is whatever the client chose to send.
export function clientIpFromForwardedFor(
  header: string | null | undefined,
  trustedProxies: readonly string[] = [],
): string | undefined {
  const chain = (header ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (chain.length === 0) return undefined;
  let candidate: string | undefined;
  if (trustedProxies.length === 0) {
    candidate = chain.length === 1 ? chain[0] : undefined;
  } else {
    const trusted = trustedList(trustedProxies);
    for (let i = chain.length - 1; i >= 0; i--) {
      const entry = chain[i]!;
      const family = isIP(entry);
      if (family && trusted.check(entry, family === 6 ? "ipv6" : "ipv4"))
        continue;
      candidate = entry;
      break;
    }
  }
  return candidate && ADDRESS_SHAPE.test(candidate) && isIP(candidate)
    ? candidate
    : undefined;
}
