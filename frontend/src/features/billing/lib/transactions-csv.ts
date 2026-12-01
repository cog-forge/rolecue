import type { useTranslations } from "next-intl";
import { encodeCSVRow } from "@/lib/csv";
import { classifyTransaction, postedCoinDelta } from "./classify-transaction";
import {
  describeTransaction,
  type DescribeTranslator,
} from "./describe-transaction";
import type { Transaction } from "../schemas/wallet-schema";

type TransactionTranslator = ReturnType<
  typeof useTranslations<"candidate.billing.transactions">
>;

export function transactionsCSV(
  transactions: Transaction[],
  userId: string,
  t: TransactionTranslator,
  describe: DescribeTranslator,
) {
  const headings = [
    t("csv.date"),
    t("columns.transaction"),
    t("csv.type"),
    t("columns.status"),
    t("csv.direction"),
    t("csv.postedCoins"),
    t("csv.order"),
  ];
  const rows = transactions.map((tx) => {
    const { kind } = classifyTransaction(tx, userId);
    const coinDelta = postedCoinDelta(tx, userId);
    const date =
      tx.created_at && !tx.created_at.startsWith("0001-01-01")
        ? new Date(tx.created_at)
        : null;
    return encodeCSVRow([
      date && Number.isFinite(date.getTime()) ? date.toISOString() : "",
      describeTransaction(tx.description, describe).title,
      t(`tabs.${kind}`),
      t(`status.${tx.status}`),
      t(
        coinDelta > 0
          ? "tabs.in"
          : coinDelta < 0
            ? "tabs.out"
            : "noBalanceChange",
      ),
      coinDelta,
      tx.payos_order_code,
    ]);
  });
  return "\uFEFF" + [encodeCSVRow(headings), ...rows].join("\r\n");
}
