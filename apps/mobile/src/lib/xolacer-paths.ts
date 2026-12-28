import type { Href } from "expo-router";
import { CHAT_V1 } from "./chat-v1";

/** What brought them here: a tag to look for, and the kindling step that asking completes. */
interface From {
	specialty?: string;
	stepId?: string;
	/** Tells one visit to the old Connect from the last. */
	t?: string;
}

/** A Xolacer's page, from anywhere in the app. */
export const xolacerHref = (params: From & { profileId: string }): Href => ({
	params: { ...params },
	pathname: CHAT_V1 ? "/xolacers/[profileId]" : "/xolacer/[profileId]",
});

/** Everyone they could ask: a sheet over where they are, or the old Connect. */
export const rosterHref = (params: From = {}): Href => ({
	params: { ...params },
	pathname: CHAT_V1 ? "/xolacers" : "/connect",
});
