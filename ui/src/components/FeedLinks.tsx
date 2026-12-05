import { useEffect, useState } from "react";

type FeedLinksProps = {
  feedId?: string;
  error?: string;
  disabled?: boolean;
};

const FeedLinks = ({ feedId, error, disabled }: FeedLinksProps) => {
  const [copyError, setCopyError] = useState<string>();
  const [copiedUrl, setCopiedUrl] = useState<string>();
  const feedUrl = feedId ? `${window.location.origin}/${feedId}/feed` : undefined;
  const appleFeedUrl = feedUrl?.replace(/^https?:/, "podcast:");
  const available = !disabled && !!feedUrl;

  useEffect(() => {
    setCopyError(undefined);
    setCopiedUrl(undefined);
  }, [feedUrl]);

  useEffect(() => {
    if (!copiedUrl) return;
    const timeout = setTimeout(() => setCopiedUrl(undefined), 2000);
    return () => clearTimeout(timeout);
  }, [copiedUrl]);

  const copyFeedUrl = async () => {
    if (!available || !feedUrl) return;
    setCopyError(undefined);
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopiedUrl(feedUrl);
    } catch {
      setCopyError("Copy unavailable. Select and copy the URL below.");
    }
  };

  return (
    <div className="ml-auto flex !w-auto max-w-full shrink-0 flex-col items-end gap-3">
      <div className="flex items-center justify-end gap-3 md:gap-4">
        <span
          role="status"
          aria-live="polite"
          className="inline-flex h-8 w-20 shrink-0 items-center justify-end text-right text-[11px] leading-4 font-semibold md:h-10 md:w-24 md:text-sm md:leading-5"
        >
          {available && copiedUrl === feedUrl && (
            <span className="whitespace-nowrap">
              Copied link to
              <br />
              RSS feed 🎉
            </span>
          )}
        </span>
        <div className="flex !w-auto shrink-0 items-center gap-2 md:gap-3">
          {[
            { name: "Apple Podcasts", icon: "applepodcasts", href: appleFeedUrl },
            {
              name: "Pocket Casts",
              icon: "pocketcasts",
              href: `pktc://subscribe/${feedUrl}`,
            },
          ].map(({ name, icon, href }) => (
            <a
              key={icon}
              aria-label={name}
              title={name}
              href={available ? href : undefined}
              aria-disabled={!available}
              className="focus-visible:outline-podmod rounded-lg transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 aria-disabled:opacity-40 aria-disabled:grayscale"
            >
              <img className="h-8 w-8 md:h-9 md:w-9" src={`/assets/${icon}.svg`} alt={name} />
            </a>
          ))}
          <button
            className="focus-visible:outline-podmod rounded-lg transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 disabled:cursor-not-allowed disabled:opacity-40 disabled:grayscale"
            type="button"
            aria-label="Copy RSS feed URL"
            title="Copy RSS feed URL"
            onClick={copyFeedUrl}
            disabled={!available}
          >
            <img className="h-8 w-8 md:h-9 md:w-9" src="/assets/rss.svg" alt="RSS" />
          </button>
        </div>
      </div>
      {copyError && available && (
        <label className="max-w-64 text-xs text-neutral-500 dark:text-neutral-400">
          RSS feed URL
          <input
            aria-label="RSS feed URL"
            className="mt-1 w-full rounded-md border-neutral-300 text-xs dark:bg-neutral-800"
            readOnly
            value={feedUrl}
            onFocus={(event) => event.target.select()}
          />
        </label>
      )}
      {(copyError || error) && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {copyError || error}
        </p>
      )}
    </div>
  );
};

export default FeedLinks;
