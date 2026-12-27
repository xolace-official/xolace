import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
	camperName,
	camperTagOf,
	generateCamperTag,
	legacyCamperTag,
} from "../lib/camperTag";

const STATUSES = ["requested", "open", "resting", "closed"] as const;
const MAX_TAG_SCAN = 200;

async function takenCamperTags(
	ctx: QueryCtx,
	xolacerProfileId: Id<"emotional_profiles">,
	except?: Id<"xolacer_conversations">
) {
	const tags: string[] = [];
	for (const status of STATUSES) {
		const rows = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_xolacer_and_status", (q) =>
				q.eq("xolacerProfileId", xolacerProfileId).eq("status", status)
			)
			.take(MAX_TAG_SCAN);
		for (const row of rows) {
			if (row._id !== except) {
				tags.push(camperTagOf(row));
			}
		}
	}
	return tags;
}

/** A tag that none of this Xolacer's other seekers has. */
export const newCamperTag = async (
	ctx: QueryCtx,
	xolacerProfileId: Id<"emotional_profiles">
) => generateCamperTag(await takenCamperTags(ctx, xolacerProfileId));

/** What the Xolacer knows this seeker as, which a row from before tags gets here. */
export async function ensureCamperName(
	ctx: MutationCtx,
	conversation: Doc<"xolacer_conversations">
) {
	if (conversation.camperTag) {
		return camperName(conversation.camperTag);
	}
	const tag = generateCamperTag(
		await takenCamperTags(ctx, conversation.xolacerProfileId, conversation._id),
		legacyCamperTag(conversation._id)
	);
	await ctx.db.patch("xolacer_conversations", conversation._id, {
		camperTag: tag,
	});
	return camperName(tag);
}
