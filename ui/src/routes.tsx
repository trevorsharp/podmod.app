import { createRootRoute, createRoute } from "@tanstack/react-router";
import MainPage from "@ui/components/MainPage";

const rootRoute = createRootRoute();

const feedConfigRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/{-$feedId}",
  component: () => {
    const { feedId } = feedConfigRoute.useParams();

    return <MainPage initialFeedId={feedId} />;
  },
});

const routeTree = rootRoute.addChildren([feedConfigRoute]);

export { routeTree };
