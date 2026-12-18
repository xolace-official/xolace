"use client";

import { useEffect } from "react";

export default function PwaRegistration() {
	// biome-ignore lint/plugin/no-unreasoned-effect: registers the service worker with the browser once on mount
	useEffect(() => {
		if (!("serviceWorker" in navigator)) {
			return;
		}
		navigator.serviceWorker
			.register("/sw.js", { scope: "/", updateViaCache: "none" })
			.catch((error) =>
				console.error("Service worker registration failed:", error)
			);
	}, []);

	return null;
}
