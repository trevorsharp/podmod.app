import formatDuration from "@shared/utils/formatDuration";
import { TvIcon } from "@heroicons/react/24/outline";

type EpisodeCardProps = {
  title: string;
  date?: string;
  duration?: number;
  timeZone?: string;
  video?: boolean;
};

const EpisodeCard = ({ title, date, duration, timeZone, video }: EpisodeCardProps) => {
  const publicationDate = date && Number.isFinite(Date.parse(date)) ? new Date(date) : undefined;

  return (
    <article className="flex flex-col items-start rounded-xl bg-neutral-100 p-5 dark:bg-neutral-800">
      <div className="preview-metadata mb-2 flex w-full flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <time dateTime={publicationDate?.toISOString()}>
          {publicationDate
            ? publicationDate.toLocaleDateString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
                year: "numeric",
                timeZone,
              })
            : "—"}
        </time>
        <span className="inline-flex shrink-0 flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
          {video && (
            <span className="inline-flex items-center" title="Video episode">
              <TvIcon className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">Video episode</span>
            </span>
          )}
          {duration !== undefined && <span>{formatDuration(duration)}</span>}
        </span>
      </div>
      <h3 className="text-podmod-ink text-lg leading-tight font-semibold dark:text-neutral-100">
        {title}
      </h3>
    </article>
  );
};

export default EpisodeCard;
