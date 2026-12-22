import type { NextConfig } from "next";

/**
 * What only the server build has. A route file named `*.server.tsx` is a page
 * there and nothing in the desktop's static export, which can't render a route
 * per request: a kit's public page (`src/app/kit`, ADR 0014) is one.
 */
export function withServerBuild(config: NextConfig): NextConfig {
	if (config.output === "export") {
		return config;
	}
	return {
		...config,
		async headers() {
			return [
				...((await config.headers?.()) ?? []),
				{
					// The file has no extension, and Apple reads it only as JSON.
					headers: [{ key: "Content-Type", value: "application/json" }],
					source: "/.well-known/apple-app-site-association",
				},
			];
		},
		pageExtensions: ["server.tsx", "tsx", "ts"],
	};
}
