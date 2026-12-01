export function sanitizeCSVCell(value: string | null | undefined): string {
  if (!value) return "";
  // Spreadsheet formulas can hide behind leading whitespace in user-provided text.
  return /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(value) ? `'${value}` : value;
}

export function encodeCSVRow(
  cells: readonly (string | number | null | undefined)[],
): string {
  return cells
    .map((cell) => {
      if (typeof cell === "number") return `"${cell}"`;
      return `"${sanitizeCSVCell(cell).replace(/"/g, '""')}"`;
    })
    .join(",");
}
