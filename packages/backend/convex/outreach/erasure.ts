import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { cancelQueuedEmail } from "./email/resend";
import { drainEmailChannelState } from "./email/state";
import { eraseTelegramChats } from "./telegram/erase";

type ProfileId = Id<"emotional_profiles">;

const BATCH = 100;
const MAX_WIPED_CHATS = 1000;
const DELETES_PER_PASS = 500;

export async function eraseForDeletion(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	await eraseTelegramChats(ctx, profileId, { accountDeleted: true });
	return false;
}

export async function eraseForWipe(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<void> {
	await eraseTelegramChats(ctx, profileId, { accountDeleted: false });
}

export async function drainOutreach(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	await drainEmailChannelState(ctx, profileId);
	const rows = await ctx.db
		.query("outreach")
		.withIndex("by_profile_created", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH);
	let more = rows.length === BATCH;
	for (const row of rows) {
		const deliveries = await ctx.db
			.query("outreach_deliveries")
			.withIndex("by_outreach", (q) => q.eq("outreachId", row._id))
			.take(BATCH);
		for (const delivery of deliveries) {
			if (delivery.channel === "email" && delivery.providerMessageId) {
				await cancelQueuedEmail(ctx, delivery.providerMessageId);
			}
			await ctx.db.delete("outreach_deliveries", delivery._id);
		}
		if (deliveries.length === BATCH) {
			more = true;
		} else {
			await ctx.db.delete("outreach", row._id);
		}
	}
	return more;
}

async function drainChats(
	ctx: MutationCtx,
	profileId: ProfileId,
	andLinks: boolean
): Promise<boolean> {
	const identities = await ctx.db
		.query("channel_identities")
		.withIndex("by_profile_channel", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(andLinks ? BATCH : MAX_WIPED_CHATS);
	if (!andLinks && identities.length === MAX_WIPED_CHATS) {
		console.error(`[erasure] wipe reached its ${MAX_WIPED_CHATS}-chat limit`);
	}
	let more = andLinks && identities.length === BATCH;
	let budget = DELETES_PER_PASS;
	for (const identity of identities) {
		if (budget === 0) {
			return true;
		}
		const take = Math.min(BATCH, budget);
		const events = await ctx.db
			.query("inbound_events")
			.withIndex("by_channel_external", (q) =>
				q.eq("channel", identity.channel).eq("externalId", identity.externalId)
			)
			.take(take);
		for (const event of events) {
			await ctx.db.delete("inbound_events", event._id);
		}
		budget -= events.length;
		if (events.length === take) {
			more = true;
		} else if (andLinks) {
			await ctx.db.delete("channel_identities", identity._id);
		}
	}
	return more;
}

export const drainChannelIdentities = (
	ctx: MutationCtx,
	profileId: ProfileId
) => drainChats(ctx, profileId, true);

export const drainInbound = (ctx: MutationCtx, profileId: ProfileId) =>
	drainChats(ctx, profileId, false);

export async function drainLinkTokens(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const tokens = await ctx.db
		.query("channel_link_tokens")
		.withIndex("by_profile_channel", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH);
	for (const token of tokens) {
		await ctx.db.delete("channel_link_tokens", token._id);
	}
	return tokens.length === BATCH;
}

export async function drainUnusedLinkTokens(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<void> {
	const tokens = await ctx.db
		.query("channel_link_tokens")
		.withIndex("by_profile_channel", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.order("desc")
		.take(BATCH);
	for (const token of tokens) {
		if (token.usedAt === undefined) {
			await ctx.db.delete("channel_link_tokens", token._id);
		}
	}
}
