import { ConvexError } from "convex/values";
import { errorMessage } from "@/features/content/run-action";

/** Why what was written didn't go through: the server's own words, or that it wasn't reached. */
export const whyNotSent = (error: unknown): string =>
	error instanceof ConvexError
		? errorMessage(error)
		: "What you wrote is still here. Check your connection and try again.";
