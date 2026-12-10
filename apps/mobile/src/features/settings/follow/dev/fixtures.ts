import type { Follow } from "@/features/settings/follow/follow-data";

const ignore = () => undefined;

export const FOLLOW_ACTIONS: Follow["actions"] = {
	emailUs: ignore,
	getHelp: ignore,
	openFeedback: ignore,
	openSocial: ignore,
	review: ignore,
};
