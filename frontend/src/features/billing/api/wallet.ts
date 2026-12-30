import { apiClient } from "@/lib/api/client";
import {
  coinPackageListEnvelopeSchema,
  depositCheckoutEnvelopeSchema,
  depositCheckoutRequestSchema,
  syncDepositEnvelopeSchema,
  transactionPageEnvelopeSchema,
  type Transaction,
  walletEnvelopeSchema,
  type DepositCheckoutRequest,
} from "../schemas/wallet-schema";

// What the ledger is narrowed by; the API searches every page, not just the one shown.
export type TransactionFilter = { q?: string; type?: string };

export const walletKeys = {
  all: (userId: string) => ["wallet", userId] as const,
  wallet: (userId: string) => [...walletKeys.all(userId), "detail"] as const,
  packages: () => ["wallet", "packages"] as const,
  transactions: (
    userId: string,
    page: number,
    pageSize: number,
    filter: TransactionFilter = {},
  ) =>
    [
      ...walletKeys.all(userId),
      "transactions",
      page,
      pageSize,
      filter,
    ] as const,
};

export async function getWallet(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/wallet", { signal });
  return walletEnvelopeSchema.parse(response.data).data;
}

export async function getCoinPackages(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/wallet/packages", { signal });
  return coinPackageListEnvelopeSchema.parse(response.data).data;
}

export async function getTransactions(
  page = 1,
  pageSize = 20,
  signal?: AbortSignal,
  filter: TransactionFilter = {},
) {
  const response = await apiClient.get<unknown>("/wallet/transactions", {
    params: {
      page,
      page_size: pageSize,
      ...(filter.q ? { q: filter.q } : {}),
      ...(filter.type ? { type: filter.type } : {}),
    },
    signal,
  });
  return transactionPageEnvelopeSchema.parse(response.data).data;
}

export async function getAllTransactions(signal: AbortSignal) {
  const pageSize = 100;
  const first = await getTransactions(1, pageSize, signal);
  const pages = Math.ceil(first.total / pageSize);
  // The personal ledger API stops returning rows after page 10,000.
  if (pages > 10_000) throw new Error("Wallet export exceeds the page limit");

  const transactions = new Map<string, Transaction>();
  for (const tx of first.items) transactions.set(tx.id, tx);
  for (let page = 2; page <= pages; page++) {
    const next = await getTransactions(page, pageSize, signal);
    if (next.total !== first.total || next.items.length === 0)
      throw new Error("Wallet transactions changed during export");
    for (const tx of next.items) transactions.set(tx.id, tx);
  }
  if (transactions.size !== first.total)
    throw new Error("Wallet transactions changed during export");
  return [...transactions.values()];
}

export async function createDepositCheckout(request: DepositCheckoutRequest) {
  const body = depositCheckoutRequestSchema.parse(request);
  const response = await apiClient.post<unknown>(
    "/wallet/deposit/checkout",
    body,
  );
  return depositCheckoutEnvelopeSchema.parse(response.data).data;
}

export async function syncDepositStatus(orderCode: number) {
  const response = await apiClient.post<unknown>("/wallet/deposit/sync", {
    order_code: orderCode,
  });
  return syncDepositEnvelopeSchema.parse(response.data).data;
}
