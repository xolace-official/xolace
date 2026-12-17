import type { RootScreen } from "@/lib/root-screen";

const MOVED = { animation: "none" } as const;

export const navigationScreens: readonly RootScreen[] = [
	{ capture: "follows", name: "browse/[...rest]", options: MOVED },
	{ capture: "follows", name: "browse/index", options: MOVED },
	{ capture: "follows", name: "browse-player", options: MOVED },
	{ capture: "follows", name: "discovery", options: MOVED },
	{ capture: "follows", name: "follow-up", options: MOVED },
	{ capture: "follows", name: "kindling-announcement", options: MOVED },
	{ capture: "follows", name: "profile/index", options: MOVED },
	{ capture: "follows", name: "profile/insights", options: MOVED },
	{ capture: "follows", name: "streak-held", options: MOVED },
	{ capture: "follows", name: "timeline/[...rest]", options: MOVED },
	{ capture: "follows", name: "timeline/index", options: MOVED },
];
