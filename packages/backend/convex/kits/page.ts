import { v } from "convex/values";
import { query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { clientItem, clientMaker, clientNeeds, listedKit } from "./read";
import { kitsEnabled } from "./switch";
import {
	clientItemValidator,
	clientMakerValidator,
	clientNeedValidator,
} from "./validators";

const closed = { kind: "closed" as const };

/**
 * A kit's "album" page (#1192). A kit that's switched off, unknown, or not on
 * the shelf reads as `closed`, never as not-found, so a page can't tell the
 * reasons apart. A link-only kit, by its share id, joins with #1240.
 */
export const get = query({
	args: { kitId: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const id = ctx.db.normalizeId("kits", args.kitId);
		const listed = await listedKit(
			ctx,
			id ? await ctx.db.get("kits", id) : null
		);
		if (!listed) {
			return closed;
		}
		const { kit, version } = listed;
		return {
			isMaker: kit.makerUserId === profile._id,
			kind: "shelf" as const,
			kit: {
				coverKey: version.coverKey,
				forWhen: version.forWhen,
				id: kit._id,
				items: version.items.map(clientItem),
				maker: clientMaker(kit),
				name: version.name,
				needs: await clientNeeds(ctx, version.needs),
				version: version.number,
			},
		};
	},
	returns: v.union(
		v.object({ kind: v.literal("closed") }),
		v.object({
			isMaker: v.boolean(),
			kind: v.literal("shelf"),
			kit: v.object({
				coverKey: v.string(),
				forWhen: v.string(),
				id: v.id("kits"),
				items: v.array(clientItemValidator),
				maker: clientMakerValidator,
				name: v.string(),
				needs: v.array(clientNeedValidator),
				version: v.number(),
			}),
		})
	),
});
