import z from "zod";
import stringOrCDATA from "./stringOrCDATA";

const atomLink = z.object({ _href: z.string() }).passthrough();

const item = z
  .object({
    title: stringOrCDATA,
    pubDate: z.string().optional(),
    "itunes:title": stringOrCDATA.optional(),
    "itunes:duration": z.string().or(z.number()).optional(),
    enclosure: z
      .object({
        _url: z.string().optional(),
        _type: z.string().optional(),
      })
      .passthrough()
      .optional(),
    "podmod-key": z
      .string()
      .optional()
      .transform(() => crypto.randomUUID()),
  })
  .passthrough();

const feed = z
  .object({
    "?xml": z.object({}).passthrough().optional(),
    rss: z
      .object({
        channel: z
          .object({
            title: stringOrCDATA,
            link: z.string().optional(),
            "atom:link": atomLink.or(z.array(atomLink)).optional(),
            "itunes:image": z
              .object({
                _href: z.string(),
              })
              .passthrough()
              .optional(),
            item: z
              .array(item)
              .or(item.transform((singleItem) => [singleItem]))
              .default([]),
          })
          .passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

export default feed;
