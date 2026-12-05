import clsx from "clsx";

type FeedPreviewHeaderProps = {
  title: string;
  imageUrl?: string;
  episodeCount?: number;
  filteredCount?: number;
};

const FeedPreviewHeader = ({
  title,
  imageUrl,
  episodeCount,
  filteredCount,
}: FeedPreviewHeaderProps) => (
  <header className="w-full self-center">
    <div
      className={clsx(
        "grid items-center md:grid-cols-[8rem_minmax(0,1fr)] md:gap-7",
        episodeCount === undefined
          ? "grid-cols-[5rem_minmax(0,1fr)] gap-3 sm:gap-5"
          : "grid-cols-[5rem_minmax(0,1fr)] gap-5",
      )}
    >
      <img
        className="aspect-square w-full rounded-xl object-cover"
        src={imageUrl || "/logo.svg"}
        alt={`${title} cover`}
        onError={(event) => {
          if (!event.currentTarget.src.endsWith("/logo.svg")) event.currentTarget.src = "/logo.svg";
        }}
      />
      <div className="min-w-0">
        <h2
          className={clsx(
            "text-podmod-ink leading-tight font-semibold break-words md:text-3xl dark:text-neutral-100",
            episodeCount === undefined ? "text-lg sm:text-2xl" : "text-2xl",
          )}
        >
          {title}
        </h2>
        {episodeCount !== undefined ? (
          <p className="preview-metadata mt-1" aria-live="polite">
            {episodeCount.toLocaleString()}
            {!!filteredCount && ` of ${(episodeCount + filteredCount).toLocaleString()}`}{" "}
            {episodeCount + (filteredCount ?? 0) === 1 ? "episode" : "episodes"}
            {!!filteredCount && " included"}
          </p>
        ) : (
          <p className="preview-metadata mt-1">Enter a source podcast URL to get started</p>
        )}
      </div>
    </div>
  </header>
);

export default FeedPreviewHeader;
