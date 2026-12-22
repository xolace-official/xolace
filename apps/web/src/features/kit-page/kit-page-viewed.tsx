"use client";

import { useEffect } from "react";

import { type KitSource, trackKitPage } from "./kit-page-analytics";
import { browserPlatform } from "./platform";

/** Counts a view of a kit's page in the browser, where a link-preview bot never gets. */
export function KitPageViewed({ kitSource }: { kitSource: KitSource }) {
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog, outside React, once the page is shown
	useEffect(() => {
		trackKitPage("kit_page_viewed", {
			kit_source: kitSource,
			platform: browserPlatform(),
		});
	}, [kitSource]);
	return null;
}
