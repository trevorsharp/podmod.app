import formatDuration from "@shared/utils/formatDuration";

type EpisodeCardProps = {
  title: string;
  date?: string;
  duration?: number;
  timeZone?: string;
};

const EpisodeCard = ({ title, date, duration, timeZone }: EpisodeCardProps) => {
  const publicationDate = date && Number.isFinite(Date.parse(date)) ? new Date(date) : undefined;

  return (
    <article className="flex flex-col items-start rounded-xl bg-neutral-100 p-5 dark:bg-neutral-800">
      <div className="preview-metadata mb-2 flex items-start justify-between gap-3">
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
        {duration !== undefined && (
          <span className="inline-flex shrink-0 items-center gap-1.5">
            {formatDuration(duration)}
          </span>
        )}
      </div>
      <h3 className="text-podmod-ink text-lg leading-tight font-semibold dark:text-neutral-100">
        {title}
      </h3>
    </article>
  );
};

export default EpisodeCard;
