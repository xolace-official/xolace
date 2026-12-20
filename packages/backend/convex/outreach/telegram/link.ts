import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import {
	action,
	internalMutation,
	type MutationCtx,
} from "../../_generated/server";
import { requireAuth } from "../../lib/auth";
import { updateNotificationPrefs } from "../../lib/notificationPrefs";
import { rateLimiter } from "../../lib/rateLimits";
import { TELEGRAM_LINK_TTL_MS } from "../../lib/shared";
import { captureOutreach, planOf } from "../analytics";
import { countryFromRegion, putChannelFirst } from "../channels";
import { channelUnavailable } from "../router";
import { linkSourceValidator } from "../validators";
import { configuredBot } from "./bot";
import { sha256Hex } from "./botApi";
import { handOverChat } from "./erase";
import {
	FALLBACK_CONSENT_VERSION,
	grantConsent,
	identitiesOf,
	identityOfChat,
	revokeIdentity,
} from "./lifecycle";
import type { Line } from "./lines";

export const LINK_TOKEN_TTL_MS = TELEGRAM_LINK_TTL_MS;
const TOKEN_BYTES = 32;
const BASE64_PADDING = /[=]+$/;

/**
 * 32 random bytes, base64url without padding: 43 characters, within
 * Telegram's `start` parameter (`A-Z a-z 0-9 _ -`, up to 64).
 *
 * @see https://core.telegram.org/bots/features#deep-linking
 */
function generateLinkToken(): string {
	let binary = "";
	for (const byte of crypto.getRandomValues(new Uint8Array(TOKEN_BYTES))) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary)
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(BASE64_PADDING, "");
}

export const storeLinkToken = internalMutation({
	args: {
		consentLanguageVersion: v.string(),
		regionCode: v.optional(v.string()),
		source: v.optional(linkSourceValidator),
		tokenHash: v.string(),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const unavailable = await channelUnavailable(ctx, "telegram", profile);
		const bot = await configuredBot(ctx);
		if (unavailable || !bot) {
			throw new ConvexError({
				code: "telegram_unavailable",
				reason: unavailable ?? "not_configured",
			});
		}
		const { ok, retryAfter } = await rateLimiter.limit(
			ctx,
			"telegramLinkMint",
			{ key: profile._id }
		);
		if (!ok) {
			throw new ConvexError({ code: "rate_limited", retryAfter });
		}
		const now = Date.now();
		const previous = await ctx.db
			.query("channel_link_tokens")
			.withIndex("by_profile_channel", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("channel", "telegram")
			)
			.order("desc")
			.first();
		if (previous && previous.usedAt === undefined) {
			await ctx.db.patch("channel_link_tokens", previous._id, { usedAt: now });
		}
		const country = countryFromRegion(args.regionCode);
		await ctx.db.insert("channel_link_tokens", {
			channel: "telegram",
			consentLanguageVersion: args.consentLanguageVersion,
			emotionalProfileId: profile._id,
			expiresAt: now + LINK_TOKEN_TTL_MS,
			tokenHash: args.tokenHash,
			...(country && { regionCode: country }),
			...(args.source && { source: args.source }),
		});
		return bot.username;
	},
	returns: v.string(),
});

/**
 * Mint a link for the signed-in user: `https://t.me/<bot>?start=<token>`,
 * good once, for 15 minutes. The app opens it (or offers Copy link).
 */
export const createLink = action({
	args: {
		consentLanguageVersion: v.string(),
		/** The device's region (ISO 3166-1 alpha-2), for crisis resources. */
		regionCode: v.optional(v.string()),
		/** Where in the app the link was started, for analytics. Default `settings`. */
		source: v.optional(linkSourceValidator),
	},
	handler: async (ctx, args): Promise<string> => {
		const token = generateLinkToken();
		const username: string = await ctx.runMutation(
			internal.outreach.telegram.link.storeLinkToken,
			{ ...args, tokenHash: await sha256Hex(token) }
		);
		return `https://t.me/${username}?start=${token}`;
	},
	returns: v.string(),
});

export async function redeemLinkToken(
	ctx: MutationCtx,
	args: {
		chatId: string;
		displayHandle?: string;
		telegramUserId?: string;
		tokenHash: string;
	}
): Promise<Line[] | null> {
	const now = Date.now();
	const token = await ctx.db
		.query("channel_link_tokens")
		.withIndex("by_hash", (q) => q.eq("tokenHash", args.tokenHash))
		.first();
	if (
		token?.channel !== "telegram" ||
		token.usedAt !== undefined ||
		token.expiresAt <= now
	) {
		return null;
	}
	const { emotionalProfileId } = token;
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.first();
	if (user?.accountStatus !== "active") {
		return null;
	}
	await ctx.db.patch("channel_link_tokens", token._id, { usedAt: now });

	const lines: Line[] = [];
	const ownRows = await identitiesOf(ctx, emotionalProfileId, "telegram");
	for (const other of ownRows) {
		if (
			other.externalId !== args.chatId &&
			(await revokeIdentity(ctx, other, "relinked", {
				accountStaysLinked: true,
			}))
		) {
			lines.push({ chatId: other.externalId, kind: "old_chat" });
		}
	}

	const existing = await identityOfChat(ctx, args.chatId);
	const linkedAt = existing ? Math.max(now, existing.linkedAt + 1) : now;
	const fields = {
		emotionalProfileId,
		linkedAt,
		status: "active" as const,
		tokenIdentifier: user.tokenIdentifier,
		...(token.regionCode && { country: token.regionCode }),
		...(args.displayHandle && { displayHandle: args.displayHandle }),
		...(args.telegramUserId && { telegramUserId: args.telegramUserId }),
	};
	const otherAccount =
		existing !== null && existing.emotionalProfileId !== emotionalProfileId;
	const moved =
		otherAccount && (await revokeIdentity(ctx, existing, "relinked"));
	if (otherAccount) {
		await handOverChat(ctx, existing, now);
	}
	if (existing) {
		await ctx.db.patch("channel_identities", existing._id, {
			displayHandle: undefined,
			...fields,
			revokedAt: undefined,
			revokedReason: undefined,
		});
	} else {
		await ctx.db.insert("channel_identities", {
			...fields,
			channel: "telegram",
			externalId: args.chatId,
		});
	}

	await grantConsent(
		ctx,
		emotionalProfileId,
		token.consentLanguageVersion ?? FALLBACK_CONSENT_VERSION
	);
	await putChannelFirst(ctx, emotionalProfileId, "telegram");
	await updateNotificationPrefs(ctx, emotionalProfileId, {
		gentleReturn: true,
	});
	await captureOutreach(
		ctx,
		"channel_linked",
		emotionalProfileId,
		async () => ({
			$set: { telegram_linked: true },
			channel: "telegram",
			plan: await planOf(ctx, emotionalProfileId),
			relink: ownRows.length > 0,
			source: token.source ?? "settings",
		})
	);
	return [
		{
			chatId: args.chatId,
			kind: moved ? "relinked" : "welcome",
			linkedAt,
		},
		...lines,
	];
}
