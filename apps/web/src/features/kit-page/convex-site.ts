import { ENV } from "@/env";

const CONVEX_CLOUD = /\.convex\.cloud\/?$/;

/** Convex serves a deployment's HTTP routes beside its functions, on `.convex.site`. Server-side only. */
export const siteUrl = () =>
	ENV.NEXT_PUBLIC_CONVEX_URL.replace(CONVEX_CLOUD, ".convex.site");
