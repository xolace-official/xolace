import { v } from "convex/values";
import { query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { xolacerOpenTo } from "../xolacers/read";
import { hiddenFor } from "./hides";
import { type KitCard, kitCard, listedKit } from "./read";
import { makerTypeNow } from "./remix";
import { kitsEnabled } from "./switch";
import { kitCardValidator } from "./validators";

/** More kits than any Xolacer has on the shelf. */
const KITS_SHOWN = 30;

/**
 * A Xolacer's kits on the shelf, newest first, for their profile (#1246): only
 * what they made as one, so an earlier kit of theirs never says who they are.
 * Empty when there's nothing to show, whatever the reason.
 */
export const onShelf = query({
	args: { xolacerProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { xolacerProfileId }) => {
		const { profile } = await requireAuth(ctx);
		if (
			!(
				kitsEnabled() &&
				(await xolacerOpenTo(ctx, profile._id, xolacerProfileId))
			)
		) {
			return [];
		}
		const isHidden = await hiddenFor(ctx, profile._id);
		const kits: KitCard[] = [];
		for await (const kit of ctx.db
			.query("kits")
			.withIndex("by_maker_and_shelf", (q) =>
				q.eq("makerUserId", xolacerProfileId).eq("shelf", "listed")
			)
			.order("desc")) {
			const listed =
				!(await isHidden(kit)) && (await makerTypeNow(ctx, kit)) === "xolacer"
					? await listedKit(ctx, kit)
					: null;
			if (listed) {
				kits.push(await kitCard(ctx, listed.kit, listed.version));
			}
			if (kits.length === KITS_SHOWN) {
				break;
			}
		}
		return kits;
	},
	returns: v.array(kitCardValidator),
});
