import { ConvexReactClient } from "convex/react";

const CONVEX_URL = process.env.EXPO_PUBLIC_CONVEX_URL;
if (!CONVEX_URL) {
	throw new Error("EXPO_PUBLIC_CONVEX_URL is not set: the app has no backend.");
}

/** The app's one Convex client. */
export const convex = new ConvexReactClient(CONVEX_URL);

// The client opens its socket on first use. That takes several round trips, so it starts here,
// while the rest of the app loads (the root layout imports this first), instead of at the first
// render: sign-in would otherwise have its token and wait for the socket. Nobody is signed in on
// it until `ConvexProviderWithClerk` says so.
convex.connectionState();
