import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { expect, test } from "vitest";

import { config } from "./proxy";

const runsOn = (path: string) =>
	doesProxyMatch({
		config,
		nextConfig: {},
		url: `https://app.xolaceinc.com${path}`,
	});

test("Clerk never sees a kit link or the files that verify the app, and still guards the rest", () => {
	expect(runsOn("/kit/k3x9p2m7q1w8e5r4t6y0u2i9")).toBe(false);
	expect(runsOn("/.well-known/apple-app-site-association")).toBe(false);
	expect(runsOn("/.well-known/assetlinks.json")).toBe(false);
	expect(runsOn("/dashboard")).toBe(true);
	expect(runsOn("/kits")).toBe(true);
});
