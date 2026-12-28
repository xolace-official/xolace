import { ConvexError } from "convex/values";
import { ERROR_CODES } from "./shared";

/** What a build from before Chat v1 is told, by what it can no longer do. */
export const chatMoved = () =>
	new ConvexError({
		code: ERROR_CODES.chatMoved,
		message: "Update Xolace to keep chatting",
	});
