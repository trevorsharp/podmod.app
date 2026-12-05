import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import feed from "@shared/schemas/feed";
import modConfigSchema from "@shared/schemas/modConfig";
import { ApiError, postOptions, request } from "@ui/utils/api";
import useFeedId from "@ui/utils/useFeedId";
import FeedLinks from "./FeedLinks";
import FeedPreview from "./FeedPreview";
import Form from "./Form";
import type { SourceError, SourceInputState } from "./Form";
import type { FeedData } from "@shared/types/FeedData";
import type { ModConfig } from "@shared/types/ModConfig";

type MainPageProps = {
  initialFeedId?: string | undefined;
};

const getConfigKey = (config: ModConfig) =>
  JSON.stringify({
    ...config,
    mods: (config.mods ?? []).filter((mod) => mod.type !== "includes-text" || mod.text !== ""),
  });

const MainPage = ({ initialFeedId }: MainPageProps) => {
  const navigate = useNavigate();
  const localFeedId = useRef<string>();
  const sourceInputStateRef = useRef<SourceInputState>("empty");
  const [sourceInputState, setSourceInputState] = useState<SourceInputState>("empty");
  const [loadingConfig, setLoadingConfig] = useState(!!initialFeedId);
  const [loadingSources, setLoadingSources] = useState(false);
  const [sourceError, setSourceError] = useState<SourceError>();
  const [sourceAttempt, setSourceAttempt] = useState(0);
  const [configError, setConfigError] = useState<string>();
  const [configRetry, setConfigRetry] = useState(0);
  const [valid, setValid] = useState(false);
  const [modConfig, setModConfig] = useState<ModConfig>();
  const [loadedFeed, setLoadedFeed] = useState<{ id: string; key: string }>();
  const [sourceFeedData, setSourceFeedData] = useState<FeedData>();
  const sourceKey = JSON.stringify(modConfig?.sources);
  const { feedId: generatedFeedId, error: linkError } = useFeedId(modConfig);
  const feedId =
    modConfig && loadedFeed?.key === getConfigKey(modConfig) ? loadedFeed.id : generatedFeedId;

  const onSourceStateChange = useCallback(
    (state: SourceInputState) => {
      sourceInputStateRef.current = state;
      setSourceInputState(state);
      if (state !== "empty") return;
      const resetUrl = localFeedId.current !== undefined || window.location.pathname !== "/";
      localFeedId.current = undefined;
      setModConfig(undefined);
      setSourceFeedData(undefined);
      setSourceError(undefined);
      setLoadingSources(false);
      setValid(false);
      if (resetUrl) {
        void navigate({
          to: "/{-$feedId}",
          params: { feedId: undefined },
          replace: true,
          resetScroll: false,
        });
      }
    },
    [navigate],
  );

  useEffect(() => {
    if (!initialFeedId || initialFeedId === localFeedId.current) return;
    const controller = new AbortController();
    setLoadingConfig(true);
    setConfigError(undefined);
    request(`/api/mod-config/${initialFeedId}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (controller.signal.aborted) return;
        const config = modConfigSchema.parse(data);
        setLoadedFeed({ id: initialFeedId, key: getConfigKey(config) });
        setModConfig(config);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setConfigError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingConfig(false);
      });
    return () => controller.abort();
  }, [initialFeedId, configRetry]);

  useEffect(() => {
    if (
      !feedId ||
      !valid ||
      loadingConfig ||
      configError ||
      feedId === initialFeedId ||
      sourceInputStateRef.current !== "valid"
    )
      return;
    localFeedId.current = feedId;
    void navigate({
      to: "/{-$feedId}",
      params: { feedId },
      replace: true,
      resetScroll: false,
    });
  }, [feedId, valid, loadingConfig, configError, initialFeedId, navigate]);

  useEffect(() => {
    if (!sourceKey) return;
    const controller = new AbortController();
    setLoadingSources(true);
    setSourceFeedData(undefined);
    setSourceError(undefined);
    request("/api/source-feed-data", postOptions(JSON.parse(sourceKey), controller.signal))
      .then((response) => response.json())
      .then((data) => {
        if (!controller.signal.aborted) setSourceFeedData(feed.parse(data));
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) {
          setSourceError({
            sources: JSON.parse(sourceKey),
            url: error instanceof ApiError ? error.sourceUrl : undefined,
            message: error.message,
          });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSources(false);
      });
    return () => controller.abort();
  }, [sourceKey, sourceAttempt]);

  return (
    <main className="flex min-h-screen items-start p-4 sm:p-8">
      <div className="flex flex-col items-center justify-center gap-12">
        <div className="flex max-w-5xl flex-col justify-center gap-10">
          <header className="@container flex max-w-5xl items-center justify-between gap-1 md:gap-6">
            <div className="flex !w-auto shrink-0 items-start">
              <a
                className="focus-visible:outline-podmod rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                href="/"
              >
                <h1 className="text-podmod text-[clamp(0.6875rem,calc((100cqw_-_13rem)/7.1),2rem)] font-extrabold md:text-5xl">
                  podmod.app
                </h1>
              </a>
            </div>
            <FeedLinks
              feedId={feedId}
              error={linkError}
              disabled={!valid || loadingSources || !sourceFeedData}
            />
          </header>
          {loadingConfig ? null : configError ? (
            <div role="alert" className="rounded-md border border-red-300 p-4">
              <p>Could not open this feed: {configError}</p>
              <button
                className="mt-3 underline"
                onClick={() => setConfigRetry((value) => value + 1)}
              >
                Try again
              </button>
              <a className="ml-4 underline" href="/">
                Start a new feed
              </a>
            </div>
          ) : (
            <Form
              modConfig={modConfig}
              setModConfig={setModConfig}
              onValidityChange={setValid}
              sourceError={sourceError}
              onSourceStateChange={onSourceStateChange}
              onSourceRetry={() => {
                if (sourceError) setSourceAttempt((attempt) => attempt + 1);
              }}
            />
          )}
        </div>
        <FeedPreview
          modConfig={modConfig}
          sourceFeedData={sourceFeedData}
          loading={loadingConfig || (loadingSources && sourceInputState === "valid")}
          blocked={sourceInputState === "invalid" || !!sourceError || !!configError}
        />
      </div>
    </main>
  );
};

export default MainPage;
