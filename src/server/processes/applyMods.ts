import { applyMods } from "@shared/modService";
import type { FeedData } from "@shared/types/FeedData";
import type { ModConfig } from "@shared/types/ModConfig";

const { feed, modConfig } = (await Bun.stdin.json()) as { feed: FeedData; modConfig: ModConfig };

await Bun.write(Bun.stdout, JSON.stringify(applyMods(feed, modConfig)));
