import { ConvexError } from "convex/values";
import { ERROR_CODES } from "./shared";

/** What a build from before Chat v1 is told, by what it can no longer do. */
export const chatMoved = () =>
	new ConvexError({
		code: ERROR_CODES.chatMoved,
		message: "Update Xolace to keep chatting",
	});

/**
 * Whether Stream has been deleted (`docs/plan/chat-v1.md` §10): the Convex env var `STREAM_GONE`,
 * apart from `CHAT_V1_LIVE`, which goes on a month before. Nothing calls Stream from then on.
 */
export const streamGone = () => process.env.STREAM_GONE === "true";
