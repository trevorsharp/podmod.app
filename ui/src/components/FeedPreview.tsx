import { useEffect, useMemo, useState } from "react";
import { applyMods } from "@shared/modService";
import getValue from "@shared/utils/getValue";
import parseDuration from "@shared/utils/parseDuration";
import decodeEntities from "@ui/utils/decodeEntities";
import EpisodeCard from "./EpisodeCard";
import FeedPreviewHeader from "./FeedPreviewHeader";
import type { FeedData } from "@shared/types/FeedData";
import type { ModConfig } from "@shared/types/ModConfig";

type FeedPreviewProps = {
  modConfig: ModConfig | undefined;
  sourceFeedData: FeedData | undefined;
  loading?: boolean;
  blocked?: boolean;
};

const FeedPreview = ({ modConfig, sourceFeedData, loading, blocked }: FeedPreviewProps) => {
  const [visibleCount, setVisibleCount] = useState(50);
  const configKey = JSON.stringify(modConfig);
  useEffect(() => setVisibleCount(50), [configKey, sourceFeedData]);
  const feedData = useMemo(() => {
    if (!sourceFeedData || !modConfig) {
      return undefined;
    }

    try {
      return applyMods(sourceFeedData, modConfig);
    } catch {
      return undefined;
    }
  }, [sourceFeedData, configKey]);

  if (blocked) return null;

  if (loading)
    return (
      <section aria-busy="true" className="w-full max-w-5xl px-2 py-6 sm:px-6">
        <div
          aria-hidden="true"
          className="grid grid-cols-1 gap-x-8 gap-y-5 motion-safe:animate-pulse md:grid-cols-2"
        >
          <div className="flex items-center gap-5">
            <div className="h-20 w-20 shrink-0 rounded-xl bg-neutral-200 dark:bg-neutral-700" />
            <div className="flex flex-col gap-2">
              <div className="h-6 w-3/4 rounded bg-neutral-200 dark:bg-neutral-700" />
              <div className="h-4 w-2/5 rounded bg-neutral-200 dark:bg-neutral-700" />
            </div>
          </div>
          <div className="h-28 rounded-xl bg-neutral-100 dark:bg-neutral-800" />
        </div>
      </section>
    );

  if (!sourceFeedData || !modConfig)
    return (
      <div className="flex max-w-5xl flex-col px-2 py-6 sm:px-6">
        <FeedPreviewHeader title="Modify your podcast feeds" />
      </div>
    );

  if (!feedData) {
    return (
      <p role="alert" className="px-2 py-6 sm:px-6">
        Could not apply these mods. They may make episode titles too long.
      </p>
    );
  }

  const coverImageUrl = feedData.rss.channel["itunes:image"]?._href;
  const feedTitle = decodeEntities(getValue(feedData.rss.channel.title));
  const weekdayMod = modConfig.mods?.find((mod) => mod.type === "day-of-week");
  const timeZone = weekdayMod?.type === "day-of-week" ? weekdayMod.timeZone : undefined;
  const episodes = feedData.rss.channel.item.sort(
    (a, b) => (Date.parse(b.pubDate ?? "") || 0) - (Date.parse(a.pubDate ?? "") || 0),
  );

  return (
    <div className="flex max-w-5xl flex-col items-center gap-8 px-2 py-6 sm:px-6">
      <div className="grid w-full grid-cols-1 items-stretch gap-x-8 gap-y-5 md:grid-cols-2">
        <FeedPreviewHeader
          title={feedTitle}
          imageUrl={coverImageUrl}
          episodeCount={episodes.length}
          filteredCount={sourceFeedData.rss.channel.item.length - episodes.length}
        />
        {episodes.slice(0, visibleCount).map((episode) => (
          <EpisodeCard
            key={episode["podmod-key"]}
            title={decodeEntities(getValue(episode.title))}
            date={episode.pubDate}
            duration={parseDuration(episode["itunes:duration"])}
            timeZone={timeZone}
            video={episode.enclosure?._type?.trim().toLowerCase().startsWith("video/")}
          />
        ))}
      </div>
      {episodes.length > visibleCount && (
        <button
          type="button"
          className="text-podmod rounded-md border border-neutral-300 px-4 py-2 text-sm font-semibold dark:border-neutral-600"
          onClick={() => setVisibleCount((count) => count + 50)}
        >
          Show more episodes ({visibleCount} of {episodes.length})
        </button>
      )}
    </div>
  );
};

export default FeedPreview;
