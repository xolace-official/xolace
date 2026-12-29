import { Workpool } from "@convex-dev/workpool";
import { v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { announcementBy } from "./core/announcements";
import { textOf } from "./core/timeline";
import { isMuted, stateFor } from "./core/unread";
import { chatLive } from "./live";
import { listenerOf, pushTo } from "./push";
import { announcementLine } from "./pushWords";

/**
 * An announcement's push, to everyone who was here as it was published. One job a person, so that one
 * that fails keeps it from nobody else, and each asks again: one deleted while its pushes go out stops
 * them, and one edited goes out as it reads by then.
 */

const announcementPool = new Workpool(components.announcementPush, {
	maxParallelism: 10,
});

/** Phones one call reads. */
const PHONES = 200;

/** Starts them. With Chat v1 off nobody gets one, then or later: no phone could open it. */
export async function pushAnnouncement(
	ctx: MutationCtx,
	itemId: Id<"chat_items">
): Promise<void> {
	if (chatLive()) {
		await ctx.scheduler.runAfter(0, internal.chat.announcementPush.fanOut, {
			itemId,
		});
	}
}

async function announced(
	ctx: MutationCtx,
	itemId: Id<"chat_items">
): Promise<Doc<"chat_items"> | null> {
	const item = await announcementBy(ctx, itemId);
	return item && item.deletedAt === undefined ? item : null;
}

/** By person and not by a cursor: a phone that registers meanwhile moves only among its owner's. */
export const fanOut = internalMutation({
	args: {
		after: v.optional(v.id("emotional_profiles")),
		itemId: v.id("chat_items"),
	},
	handler: async (ctx, { after, itemId }) => {
		if (!(await announced(ctx, itemId))) {
			return null;
		}
		const phones = await ctx.db
			.query("push_devices")
			.withIndex("by_profile_live", (q) =>
				after ? q.gt("emotionalProfileId", after) : q
			)
			.take(PHONES);
		const people = new Set(
			phones
				.filter(({ appVersion }) => appVersion !== undefined)
				.map(({ emotionalProfileId }) => emotionalProfileId)
		);
		// More of the last one's phones may come after these, and the next call begins past them.
		const last =
			phones.length === PHONES ? phones.at(-1)?.emotionalProfileId : undefined;
		if (last) {
			people.add(last);
		}
		await announcementPool.enqueueMutationBatch(
			ctx,
			internal.chat.announcementPush.toPerson,
			[...people].map((profileId) => ({ itemId, profileId }))
		);
		if (last) {
			await ctx.scheduler.runAfter(0, internal.chat.announcementPush.fanOut, {
				after: last,
				itemId,
			});
		}
		return null;
	},
	returns: v.null(),
});

export const toPerson = internalMutation({
	args: {
		itemId: v.id("chat_items"),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { itemId, profileId }) => {
		const item = await announced(ctx, itemId);
		const profile = await ctx.db.get("emotional_profiles", profileId);
		if (!(item && profile) || profile._creationTime > item.createdAt) {
			return null;
		}
		const { conversationId, ordinal = 0 } = item;
		const state = await stateFor(ctx, conversationId, profileId);
		const listener = await listenerOf(ctx, profileId);
		// Never twice to one phone, even if this is run again.
		const devices = listener?.devices.filter(
			({ announcedOrdinal = 0 }) => announcedOrdinal < ordinal
		);
		if (
			!(listener && devices?.length) ||
			(state?.readOrdinal ?? 0) >= ordinal
		) {
			return null;
		}
		for (const { _id } of devices) {
			await ctx.db.patch("push_devices", _id, { announcedOrdinal: ordinal });
		}
		await pushTo(
			ctx,
			{ ...listener, devices },
			{
				about: announcementLine(item.title, textOf(item)),
				data: { conversationId, itemId, ordinal },
				isQuiet: isMuted(state, Date.now()),
				once: itemId,
				type: "chat_announcement",
			}
		);
		return null;
	},
	returns: v.null(),
});
