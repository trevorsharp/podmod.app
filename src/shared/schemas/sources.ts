import z from "zod";
import url from "./url";

export const maxSourceFeeds = 100;

export const source = z.preprocess(
  (value) => (typeof value === "string" ? value.trim() || undefined : value),
  url.optional(),
);

const sources = z
  .array(source)
  .transform((values) => values.filter((value): value is string => value !== undefined))
  .refine((values) => values.length > 0, "Must contain at least one source")
  .refine(
    (values) => values.length <= maxSourceFeeds,
    `Must contain no more than ${maxSourceFeeds} sources`,
  );

export default sources;
