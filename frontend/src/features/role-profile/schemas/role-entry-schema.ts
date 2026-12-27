import { z } from "zod";
import { normalizeRoleText } from "../lib/role-text";
import { guardMessages, type RoleValidation } from "./role-validation";

/** The shortest job description the API analyses, in characters after white space is cleaned up. */
export const ENTRY_MIN = 100;

export function createEntrySchema(v: RoleValidation) {
  return z.object({
    rawText: z.string().refine((value) => {
      const length = [...normalizeRoleText(value)].length;
      return length >= ENTRY_MIN && length <= 20_000;
    }, v("entryLength")),
  });
}
export const entrySchema = createEntrySchema(guardMessages);

export type EntryValues = z.infer<typeof entrySchema>;
