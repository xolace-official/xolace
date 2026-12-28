import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { recordFlip } from "./core/cutover";
import { chatLive } from "./live";

/** Every minute (`crons.ts`): with the switch off it reads nothing, and later the one row. */
export const record = internalMutation({
	args: {},
	handler: async (ctx) => {
		if (chatLive()) {
			await recordFlip(ctx, Date.now());
		}
		return null;
	},
	returns: v.null(),
});
