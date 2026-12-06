import z from "zod";
import mod from "./mod";
import url from "./url";
import sources from "./sources";

export const MAX_SOURCES_PER_FEED = 32;

const modConfig = z.object({
  version: z.custom<`v${number}`>((val) => /^v\d+$/g.test(val as string)),
  sources: sources.refine(
    (values) => values.length <= MAX_SOURCES_PER_FEED,
    `Feeds may contain at most ${MAX_SOURCES_PER_FEED} sources`,
  ),
  title: z
    .string()
    .min(1)
    .or(z.literal(""))
    .optional()
    .transform((val) => (val === "" ? undefined : val)),
  imageUrl: url
    .or(z.literal(""))
    .optional()
    .transform((val) => (val === "" ? undefined : val)),
  mods: z.array(mod).optional(),
});

export default modConfig;
