import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../../_generated/server";
import { captureUnlinked } from "../analytics";
import type { OutreachChannel, revokedReasonValidator } from "../validators";
import { collapseChat } from "./checkIn";

type RevokedReason = Infer<typeof revokedReasonValidator>;

const MAX_IDENTITIES_PER_CHANNEL = 10;

const DAY_MS = 24 * 3_600_000;
export const REVOKED_RETENTION_MS = 30 * DAY_MS;
const PURGE_BATCH = 100;

export const FALLBACK_CONSENT_VERSION = "1.0";

export function isLive(identity: Doc<"channel_identities">): boolean {
	return identity.status === "active" || identity.status === "paused";
}

export function currentLink(
	identities: Doc<"channel_identities">[]
): Doc<"channel_identities"> | undefined {
	return (
		identities.find((i) => i.status === "active") ??
		identities.find((i) => i.status === "paused")
	);
}

export function lastRevoked(
	identities: Doc<"channel_identities">[]
): Doc<"channel_identities"> | undefined {
	return identities
		.filter((i) => i.status === "revoked")
		.sort((a, b) => (b.revokedAt ?? 0) - (a.revokedAt ?? 0))[0];
}

const IDENTITY_STATUSES = ["active", "paused", "revoked"] as const;

export async function identitiesOf(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	channel: OutreachChannel
): Promise<Doc<"channel_identities">[]> {
	const rows: Doc<"channel_identities">[] = [];
	for (const status of IDENTITY_STATUSES) {
		rows.push(
			...(await ctx.db
				.query("channel_identities")
				.withIndex("by_profile_channel_status", (q) =>
					q
						.eq("emotionalProfileId", emotionalProfileId)
						.eq("channel", channel)
						.eq("status", status)
				)
				.order("desc")
				.take(MAX_IDENTITIES_PER_CHANNEL))
		);
	}
	return rows;
}

export async function identityOfChat(
	ctx: QueryCtx,
	chatId: string
): Promise<Doc<"channel_identities"> | null> {
	return await ctx.db
		.query("channel_identities")
		.withIndex("by_channel_external", (q) =>
			q.eq("channel", "telegram").eq("externalId", chatId)
		)
		.first();
}

export async function grantConsent(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	consentLanguageVersion: string
): Promise<void> {
	const now = Date.now();
	await ctx.db.insert("consent_records", {
		consentLanguageVersion,
		consentType: "telegram_outreach",
		createdAt: now,
		emotionalProfileId,
		grantedAt: now,
		status: "granted",
	});
}

async function revokeConsent(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	const lastGrant = await ctx.db
		.query("consent_records")
		.withIndex("by_profile_type", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.eq("consentType", "telegram_outreach")
		)
		.order("desc")
		.first();
	const now = Date.now();
	await ctx.db.insert("consent_records", {
		consentLanguageVersion:
			lastGrant?.consentLanguageVersion ?? FALLBACK_CONSENT_VERSION,
		consentType: "telegram_outreach",
		createdAt: now,
		emotionalProfileId,
		revokedAt: now,
		status: "revoked",
	});
}

export async function revokeIdentity(
	ctx: MutationCtx,
	identity: Doc<"channel_identities">,
	reason: RevokedReason,
	options: { accountStaysLinked?: boolean } = {}
): Promise<boolean> {
	if (!isLive(identity)) {
		return false;
	}
	await ctx.db.patch("channel_identities", identity._id, {
		awaitingReflection: undefined,
		pendingBurst: undefined,
		recentTurns: undefined,
		revokedAt: Date.now(),
		revokedReason: reason,
		status: "revoked",
	});
	await revokeConsent(ctx, identity.emotionalProfileId);
	await collapseChat(ctx, identity.externalId);
	const stillLinked =
		options.accountStaysLinked === true ||
		(
			await identitiesOf(ctx, identity.emotionalProfileId, identity.channel)
		).some(isLive);
	await captureUnlinked(ctx, identity, reason, stillLinked);
	return true;
}

/** How long Telegram lets a bot delete its own message in a private chat. */
export const DELETABLE_FOR_MS = 2 * DAY_MS;
const MAX_SENT_KEPT = 300;

export async function rememberSent(
	ctx: MutationCtx,
	chatId: string,
	messageId: string,
	{ forLink, sentSince }: { forLink?: boolean; sentSince?: number } = {}
): Promise<void> {
	const identity = await identityOfChat(ctx, chatId);
	const clearedSince =
		sentSince !== undefined &&
		identity?.historyClearedAt !== undefined &&
		identity.historyClearedAt >= sentSince;
	const accountGone = !identity || identity.revokedReason === "account_deleted";
	if (clearedSince || (accountGone && forLink === true)) {
		await ctx.scheduler.runAfter(
			0,
			internal.outreach.telegram.erase.eraseChats,
			{ chats: [{ chatId, messageIds: [messageId], note: false }] }
		);
		return;
	}
	if (!identity) {
		return;
	}
	const now = Date.now();
	const kept = (identity.sentMessages ?? []).filter(
		(m) => m.at > now - DELETABLE_FOR_MS
	);
	await ctx.db.patch("channel_identities", identity._id, {
		sentMessages: [...kept, { at: now, id: messageId }].slice(-MAX_SENT_KEPT),
	});
}

export const recordSent = internalMutation({
	args: {
		chatId: v.string(),
		forLink: v.optional(v.boolean()),
		messageId: v.string(),
		sentSince: v.optional(v.number()),
	},
	handler: async (ctx, { chatId, forLink, messageId, sentSince }) => {
		await rememberSent(ctx, chatId, messageId, {
			...(forLink !== undefined && { forLink }),
			...(sentSince !== undefined && { sentSince }),
		});
		return null;
	},
	returns: v.null(),
});

export const markUnreachable = internalMutation({
	args: {
		chatId: v.string(),
		linkedAt: v.optional(v.number()),
	},
	handler: async (ctx, { chatId, linkedAt }) => {
		const identity = await identityOfChat(ctx, chatId);
		if (
			identity &&
			(linkedAt === undefined || identity.linkedAt === linkedAt)
		) {
			await revokeIdentity(ctx, identity, "unreachable");
		}
		return null;
	},
	returns: v.null(),
});

const STRIP_BATCH = 200;

export const purgeRevoked = internalMutation({
	args: {},
	handler: async (ctx) => {
		const expired = await ctx.db
			.query("channel_identities")
			.withIndex("by_status_revokedAt", (q) =>
				q
					.eq("status", "revoked")
					// A revoked row always has `revokedAt`; never purge one without.
					.gt("revokedAt", 0)
					.lte("revokedAt", Date.now() - REVOKED_RETENTION_MS)
			)
			.take(PURGE_BATCH);
		let budget = STRIP_BATCH;
		let more = expired.length === PURGE_BATCH;
		for (const identity of expired) {
			if (identity.channel === "telegram") {
				if (budget === 0) {
					more = true;
					break;
				}
				const sent = await ctx.db
					.query("outreach_deliveries")
					.withIndex("by_chat_check_in", (q) =>
						q.eq("providerChatId", identity.externalId)
					)
					.take(budget);
				for (const delivery of sent) {
					await ctx.db.patch("outreach_deliveries", delivery._id, {
						providerChatId: undefined,
						providerMessageId: undefined,
					});
				}
				budget -= sent.length;
				if (budget === 0) {
					more = true;
					break;
				}
			}
			await ctx.db.delete("channel_identities", identity._id);
		}
		if (more) {
			await ctx.scheduler.runAfter(
				0,
				internal.outreach.telegram.lifecycle.purgeRevoked,
				{}
			);
		}
		return null;
	},
	returns: v.null(),
});
