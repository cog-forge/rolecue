import { z } from "zod";

export const listingStatusSchema = z.enum([
  "draft",
  "pending",
  "active",
  "rejected",
  "delisted",
  "suspended",
]);
export type ListingStatus = z.infer<typeof listingStatusSchema>;
export const catalogSortSchema = z.enum([
  "newest",
  "popular",
  "price_asc",
  "price_desc",
  "title_asc",
]);
export type CatalogSort = z.infer<typeof catalogSortSchema>;
const timestamp = z.string().datetime({ offset: true });
const publicFields = {
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  default_personality: z.string(),
  price_coins: z.number().int().positive(),
  preview_url: z.string().nullable(),
  created_at: timestamp,
};
const seller = z.object({ display_name: z.string() });
export const catalogItemSchema = z.object({
  ...publicFields,
  seller,
  already_owned: z.boolean(),
  is_own_listing: z.boolean(),
});
export type CatalogItem = z.infer<typeof catalogItemSchema>;
const privateFields = {
  ...publicFields,
  asset_id: z.string().uuid(),
  status: listingStatusSchema,
  review_note: z.string().nullable(),
  reviewed_at: timestamp.nullable(),
  updated_at: timestamp,
};
export const sellerListingSchema = z.object({
  ...privateFields,
  can_edit: z.boolean(),
  can_submit: z.boolean(),
  can_delist: z.boolean(),
});
export type SellerListing = z.infer<typeof sellerListingSchema>;
export const adminListingSchema = z.object({
  ...privateFields,
  seller,
  seller_id: z.string().uuid(),
  asset_ready: z.boolean(),
  reviewed_by: z.string().uuid().nullable(),
  // When the seller agreed to share the avatar's personal image, and to which wording (null before the consent existed).
  image_sharing_consent_at: timestamp.nullable().optional(),
  image_sharing_consent_version: z.string().nullable().optional(),
});
export type AdminListing = z.infer<typeof adminListingSchema>;
export const envelope = <T extends z.ZodType>(data: T) => z.object({ data });
export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    pagination: z.object({
      limit: z.number().int().positive(),
      offset: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
    }),
  });
export const eligibleSchema = z.array(
  z.object({ avatar_id: z.string().uuid(), name: z.string() }),
);
export const previewSourceSchema = z.object({ avatar_id: z.string().uuid() });
export const receiptSchema = z.object({
  avatar: z
    .object({
      id: z.string().uuid(),
      name: z.string(),
      personality: z.string(),
      created_at: timestamp,
      updated_at: timestamp,
    })
    .nullable(),
  transaction: z.object({
    id: z.string().uuid(),
    amount: z.number().int().positive(),
    currency: z.literal("COIN"),
    created_at: timestamp,
  }),
  balance: z.number().int().nonnegative(),
  replayed: z.boolean(),
});
export type PurchaseReceipt = z.infer<typeof receiptSchema>;

// Count code points just as the API counts Go runes, including emoji.
const text = (max: number, required: boolean, message: string) =>
  z
    .string()
    .trim()
    .refine(
      (value) =>
        (!required || value.length > 0) &&
        Array.from(value).length <= max &&
        !value.includes("\0"),
      message,
    );
// What a listing says to buyers: long enough, and not only symbols or repeated characters. Mirrors contentText in
// api/internal/features/marketplace/domain/listing.go.
const differentLetters = (value: string) =>
  new Set(value.toLowerCase().match(/\p{L}/gu) ?? []).size;
const content = (
  { min, max, letters }: { min: number; max: number; letters: number },
  messages: { length: string; words: string },
) =>
  z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      const length = Array.from(value).length;
      const message =
        length < min || length > max || value.includes("\0")
          ? messages.length
          : differentLetters(value) < letters
            ? messages.words
            : null;
      if (message) ctx.addIssue({ code: "custom", message });
    });
export const listingTextLimits = {
  title: { min: 3, max: 100, letters: 2 },
  description: { min: 10, max: 2000, letters: 5 },
  default_personality: { min: 20, max: 2000, letters: 5 },
} as const;
// The price range a listing may carry when nothing narrower is known: the API's hard limits (the database CHECK).
// An Admin can narrow it (GET /public/pricing); the API enforces the range either way.
export const hardListingPriceRange = { min: 1, max: 1_000_000 } as const;

export function createListingFormSchema(
  message: (
    key:
      | "required"
      | "titleLength"
      | "personalityLength"
      | "descriptionLength"
      | "realWords"
      | "priceInvalid",
  ) => string,
  range: { min: number; max: number } = hardListingPriceRange,
) {
  return z.object({
    avatar_id: z.string().uuid(message("required")),
    title: content(listingTextLimits.title, {
      length: message("titleLength"),
      words: message("realWords"),
    }),
    // Optional, so an empty one passes.
    description: z
      .string()
      .trim()
      .pipe(
        z.union([
          z.literal(""),
          content(listingTextLimits.description, {
            length: message("descriptionLength"),
            words: message("realWords"),
          }),
        ]),
      ),
    default_personality: content(listingTextLimits.default_personality, {
      length: message("personalityLength"),
      words: message("realWords"),
    }),
    price_coins: z
      .number({ error: message("priceInvalid") })
      .int(message("priceInvalid"))
      .min(range.min, message("priceInvalid"))
      .max(range.max, message("priceInvalid")),
  });
}
export type ListingFormValues = z.infer<
  ReturnType<typeof createListingFormSchema>
>;
export const listingFormSchema = createListingFormSchema((key) => key);
export const expectedVersionSchema = z.object({
  expected_updated_at: timestamp,
});
// The API refuses a submit without the seller's consent to share the avatar's personal image.
export const submitListingSchema = expectedVersionSchema.extend({
  image_sharing_consent: z.literal(true),
});
export const reasonSchema = text(2000, true, "reasonInvalid");
