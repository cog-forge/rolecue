import { createTranslator } from "next-intl";
import { expect, it, vi } from "vitest";
import { getAllTransactions } from "@/features/billing/api/wallet";
import { transactionsCSV } from "@/features/billing/lib/transactions-csv";
import type { Transaction } from "@/features/billing/schemas/wallet-schema";
import candidate from "@/lib/i18n/messages/en/candidate.json";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get } }));

const transaction: Transaction = {
  id: "base",
  amount: 20,
  currency: "COIN",
  from: "user",
  status: "success",
};

function page(items: Transaction[], number: number, total: number) {
  return {
    data: {
      success: true,
      data: { items, total, page: number, page_size: 100 },
    },
  };
}

it("fetches all pages of the signed-in account for export", async () => {
  const first = Array.from({ length: 100 }, (_, index) => ({
    ...transaction,
    id: String(index),
  }));
  const last = { ...transaction, id: "last" };
  get.mockReset();
  get
    .mockResolvedValueOnce(page(first, 1, 101))
    .mockResolvedValueOnce(page([last], 2, 101));
  const { signal } = new AbortController();
  expect(await getAllTransactions(signal)).toEqual([...first, last]);
  expect(get.mock.calls).toEqual([
    ["/wallet/transactions", { params: { page: 1, page_size: 100 }, signal }],
    ["/wallet/transactions", { params: { page: 2, page_size: 100 }, signal }],
  ]);
});

it("rejects an incomplete export if records shift between pages", async () => {
  const first = Array.from({ length: 100 }, (_, index) => ({
    ...transaction,
    id: String(index),
  }));
  get.mockReset();
  get
    .mockResolvedValueOnce(page(first, 1, 101))
    .mockResolvedValueOnce(page([first[99]], 2, 101));
  await expect(
    getAllTransactions(new AbortController().signal),
  ).rejects.toThrow("Wallet transactions changed during export");
});

it("keeps signed numeric movements, escapes text, and records zero for pending orders", () => {
  const t = createTranslator({
    locale: "en",
    messages: { candidate },
    namespace: "candidate.billing.transactions",
  });
  const describe = createTranslator({
    locale: "en",
    messages: { candidate },
    namespace: "candidate.billing.describe",
  });
  const csv = transactionsCSV(
    [
      {
        ...transaction,
        description: '=UNTRUSTED("a,b")',
        created_at: "2026-12-01T09:00:00+07:00",
      },
      {
        ...transaction,
        status: "pending",
        from: null,
        to: "user",
        payos_order_code: 123,
      },
    ],
    "user",
    t,
    describe,
  );
  const [head, posted, pending] = csv.split("\r\n");
  expect(head).toBe(
    '\uFEFF"Date (UTC)","Transaction","Type","Status","Direction","Posted coins","PayOS order"',
  );
  expect(posted).toBe(
    '"2026-12-01T02:00:00.000Z","\'=UNTRUSTED(""a,b"")","Coin Spending","Success","Coins out","-20",""',
  );
  expect(pending).toBe(
    '"","Coin transaction","Top-ups (PayOS)","Pending","No balance change","0","123"',
  );
});
