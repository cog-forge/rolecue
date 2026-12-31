import { createHash } from "node:crypto";

export class SeedError extends Error {}

// Generate the same independent UUIDs after each reset, including media keys.
export function id(...parts) {
  const hash = createHash("sha256")
    .update(["rolecue", "demo", ...parts].join("/"))
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x80;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function required(key) {
  const value = process.env[key];
  if (!value) throw new SeedError(`${key} is required.`);
  return value;
}

export function identifier(name) {
  return `"${name.replaceAll('"', '""')}"`;
}

// Rows of one table may name different columns: a column a row leaves out takes its DEFAULT, never NULL and
// never another row's shape.
export async function insertRows(db, table, rows) {
  if (!rows.length) return;
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  for (let offset = 0; offset < rows.length; offset += 200) {
    const values = [];
    const tuples = rows.slice(offset, offset + 200).map((row) => {
      const placeholders = columns.map((column) => {
        if (!(column in row)) return "DEFAULT";
        values.push(row[column]);
        return `$${values.length}`;
      });
      return `(${placeholders.join(", ")})`;
    });
    try {
      await db.query(
        `INSERT INTO public.${identifier(table)} (${columns.map(identifier).join(", ")}) VALUES ${tuples.join(", ")}`,
        values,
      );
    } catch (error) {
      // The constraint or column name helps; the detail text can carry values, so it stays out.
      const where = error.constraint ?? error.column ?? "";
      throw new SeedError(
        `Could not insert demo rows into ${table} (${error.code ?? error.name}${where ? ` ${where}` : ""}).`,
      );
    }
  }
}

// A jsonb value. node-postgres sends a JS array as a Postgres array, so jsonb goes as text.
export function json(value) {
  return JSON.stringify(value);
}

export const hour = 3_600_000;
export const day = 24 * hour;
export const mediaPrefix = "rolecue-demo/v1";

export function recordKey(interviewId) {
  return `${mediaPrefix}/recordings/v2/${interviewId}.webm`;
}

export function cvKey(applicationId) {
  return `${mediaPrefix}/cv/${applicationId}.pdf`;
}

export function jdKey(jdId) {
  return `${mediaPrefix}/jd/${jdId}.pdf`;
}
