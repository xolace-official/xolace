/**
 * Signing a gift (#1026): a giver may sign the gift they buy with a typed
 * name and a short note, which whoever holds its code sees.
 *
 * - `check`, before payment: the letters check (`letters/decide.ts`) reads
 *   the note and name together, as the recipient will. A refusal comes back
 *   with a line to edit by; words that pass are remembered as a hash
 *   (`gift_signature_checks`), never as words, for a day.
 * - `sign`, once the gift is recorded (by the app or the webhook, either
 *   first): attaches the name and note to the caller's own gift, only if
 *   that gift has none yet and these exact words passed `check`. The
 *   client's word that they passed is never trusted. Once set, they never
 *   change. A gift never signed is valid and unsigned.
 *
 * The name goes through the check with the note: it is free text a
 * stranger may read (the claim sheet, the public gift page in #1037).
 */
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
} from "../_generated/server";
import { letterCheckDeps } from "../ai/letters/run";
import { resourcesFor } from "../ai/safeguard";
import { raiseEscalation } from "../escalation/events";
import { checkLetterText, type LetterCheck } from "../letters/decide";
import type { FixableCategory } from "../letters/lines";
import { textHashOf } from "../letters/rules";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import {
	ERROR_CODES,
	type GiftSignature,
	giftSignatureOf,
	isSigned,
} from "../lib/shared";
import { talkPeakValidator } from "../lib/validators";
import { countryOf } from "../preferences/country";

/** How long words that passed `check` may sign a gift: the purchase, with room for the webhook. */
export const SIGNATURE_CHECK_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * The letters check's fixable categories a gift's note is refused for.
 * The rest are about writing to a stranger in pain (names that could point
 * to someone, tone, staying on topic); a note to someone the giver knows
 * may name them, wish them a happy birthday or tell them to cheer up.
 */
const REFUSED_FIXABLE = [
	"contact",
	"link",
	"selling",
	"medical",
	"graphic",
] as const satisfies readonly FixableCategory[];
type RefusedFixable = (typeof REFUSED_FIXABLE)[number];

const refusalValidator = v.union(
	// The giver may be at risk: care, and an escalation.
	v.literal("risk"),
	// Hostile, by the classifier or moderation's content-policy rejection.
	v.literal("hostile"),
	// Not in a language the check reads (English at launch).
	v.literal("language"),
	// The check couldn't finish: nothing unchecked is signed.
	v.literal("unavailable"),
	...REFUSED_FIXABLE.map((c) => v.literal(c))
);
type SignatureRefusal = Infer<typeof refusalValidator>;

/**
 * What a giver is told when their words can't go with the gift: one line
 * per reason, written by people. A risk opens care in the app instead.
 */
const SIGNATURE_LINES: Record<SignatureRefusal, string> = {
	contact:
		"A gift’s note can’t carry contact details, since anyone with its link can read it. Could you take them out?",
	graphic:
		"Some of this is more detail than a gift’s note can carry. Could you say it more gently?",
	hostile: "This can’t go with a gift. Could you write something else?",
	language: "Notes and names are English-only for now.",
	link: "A gift’s note can’t carry links. Could you say it in your own words?",
	medical:
		"A gift’s note can’t give medical or medication advice. Could you take that part out?",
	risk: "This can’t go with the gift. If things feel heavy, you don’t have to hold them alone.",
	selling:
		"A gift’s note can’t sell or point someone to a paid service. Could you take that part out?",
	unavailable:
		"We couldn’t check your note just now. Try again, or buy the gift without it.",
};

const isRefusedFixable = (c: FixableCategory): c is RefusedFixable =>
	(REFUSED_FIXABLE as readonly FixableCategory[]).includes(c);

/** What the letters check's decision means for a gift's signature: null when it may go. */
function signatureRefusal(verdict: LetterCheck): SignatureRefusal | null {
	switch (verdict.kind) {
		case "risk":
			return "risk";
		case "held":
			return "hostile";
		case "lang":
			return "language";
		case "unavailable":
			return "unavailable";
		case "fixable":
			// The check returns only refused categories (`REFUSED_FIXABLE`
			// is passed in); anything else fails closed, never a pass.
			return isRefusedFixable(verdict.category)
				? verdict.category
				: "unavailable";
		default:
			return null;
	}
}

/** The signature as its reader sees it: the note, then the name under a dash. */
const signedText = ({ name, note }: GiftSignature) =>
	[note, name && `— ${name}`].filter(Boolean).join("\n\n");

const hashOf = (signature: GiftSignature) =>
	textHashOf(JSON.stringify([signature.name ?? "", signature.note ?? ""]));

/** The signature as typed, within its limits, or a thrown error. */
function signatureFrom(typed: GiftSignature): GiftSignature {
	const signature = giftSignatureOf(typed);
	if (!signature) {
		throw new ConvexError({
			code: ERROR_CODES.giftSignatureTooLong,
			message: "That name or note is too long.",
		});
	}
	return signature;
}

const signatureArgs = {
	name: v.optional(v.string()),
	note: v.optional(v.string()),
};

/**
 * Checks a name and note before the gift is bought: `{ ok: true }`, or why
 * they can't go with it and a line to edit by. Throws for words over the
 * limits, and when the caller has checked too often.
 */
export const check = action({
	args: signatureArgs,
	handler: async (
		ctx,
		typed
	): Promise<
		{ ok: true } | { ok: false; reason: SignatureRefusal; line: string }
	> => {
		const signature = signatureFrom(typed);
		if (!isSigned(signature)) {
			return { ok: true };
		}
		const { ok, profileId } = await ctx.runMutation(
			internal.gifts.sign.beginCheck,
			{}
		);
		if (!ok) {
			throw new ConvexError({
				code: ERROR_CODES.rateLimited,
				message: "Too many tries. Try again later.",
			});
		}
		// Only the categories a gift refuses: the first of those flagged
		// decides, and one a gift allows never skips an unfinished check.
		const decided = await checkLetterText(
			signedText(signature),
			letterCheckDeps,
			REFUSED_FIXABLE
		);
		const reason = signatureRefusal(decided);
		if (decided.kind === "risk") {
			await ctx.runMutation(internal.gifts.sign.raiseRisk, {
				level: decided.level,
				profileId,
				...(decided.peak && { peak: decided.peak }),
			});
		}
		if (reason) {
			return { line: SIGNATURE_LINES[reason], ok: false, reason };
		}
		await ctx.runMutation(internal.gifts.sign.passed, {
			hash: await hashOf(signature),
			profileId,
		});
		return { ok: true };
	},
	returns: v.union(
		v.object({ ok: v.literal(true) }),
		v.object({
			line: v.string(),
			ok: v.literal(false),
			reason: refusalValidator,
		})
	),
});

/** `check`'s caller and its rate limit: a mutation, since the limiter writes. */
export const beginCheck = internalMutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const { ok } = await rateLimiter.limit(ctx, "giftSignatureCheck", {
			key: profile._id,
		});
		return { ok, profileId: profile._id };
	},
	returns: v.object({ ok: v.boolean(), profileId: v.id("emotional_profiles") }),
});

/** Care for a giver whose words read as a crisis: one `"gift"` escalation, never the words. */
export const raiseRisk = internalMutation({
	args: {
		level: v.union(v.literal("elevated"), v.literal("crisis")),
		peak: v.optional(talkPeakValidator),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { level, peak, profileId }) => {
		if (await isErased(ctx, profileId)) {
			return null;
		}
		const crisis = level === "crisis";
		await raiseEscalation(ctx, {
			actionTaken: crisis ? "crisis_line_presented" : "resources_shown",
			emotionalProfileId: profileId,
			resourcesPresented: resourcesFor(
				crisis ? "crisis" : "support",
				await countryOf(ctx, profileId)
			),
			source: "gift",
			triggerConfidence: peak?.triggerConfidence ?? 0,
			triggerEvidence: peak?.triggerEvidence ?? `gift check: ${level}`,
			triggerType: peak?.triggerType ?? "implicit_risk_language",
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Whether the giver's account went (or started going) while the model ran:
 * nothing may be written for them after the purge began.
 */
async function isErased(ctx: MutationCtx, profileId: Id<"emotional_profiles">) {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	return profile === null || profile.erasedAt !== undefined;
}

const checkOf = (
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	hash: string
) =>
	ctx.db
		.query("gift_signature_checks")
		.withIndex("by_profileId_and_hash", (q) =>
			q.eq("profileId", profileId).eq("hash", hash)
		)
		.unique();

/**
 * Words that passed: vouched for one gift recorded from now, for a day,
 * then forgotten. Checking the same words again starts the day over.
 */
export const passed = internalMutation({
	args: { hash: v.string(), profileId: v.id("emotional_profiles") },
	handler: async (ctx, { hash, profileId }) => {
		if (await isErased(ctx, profileId)) {
			return null;
		}
		const checkedAt = Date.now();
		const expiresAt = checkedAt + SIGNATURE_CHECK_TTL_MS;
		const row = await checkOf(ctx, profileId, hash);
		let id = row?._id;
		if (id) {
			await ctx.db.patch("gift_signature_checks", id, {
				checkedAt,
				expiresAt,
			});
		} else {
			id = await ctx.db.insert("gift_signature_checks", {
				checkedAt,
				expiresAt,
				hash,
				profileId,
			});
		}
		await ctx.scheduler.runAt(expiresAt, internal.gifts.sign.expire, { id });
		return null;
	},
	returns: v.null(),
});

/** Forgets a passed check at its expiry; one checked again since lives on. */
export const expire = internalMutation({
	args: { id: v.id("gift_signature_checks") },
	handler: async (ctx, { id }) => {
		const row = await ctx.db.get("gift_signature_checks", id);
		if (row && row.expiresAt <= Date.now()) {
			await ctx.db.delete("gift_signature_checks", id);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Signs the caller's gift with a name and note that passed `check`. The app
 * calls it once the gift it bought shows in "Gifts you've given", whichever
 * recorded it. Only an unclaimed gift recorded after the check passed, and
 * each passed check signs one gift: so the words go on the gift bought
 * with them, not on an older one, nor one its recipient already saw.
 * Answers what happened; nothing changes unless "signed".
 */
export const sign = mutation({
	args: { giftId: v.id("gifts"), ...signatureArgs },
	handler: async (ctx, { giftId, ...typed }) => {
		const { profile } = await requireAuth(ctx);
		const gift = await ctx.db.get("gifts", giftId);
		if (gift?.giverProfileId !== profile._id) {
			return "not_giver" as const;
		}
		if (gift.name !== undefined || gift.note !== undefined) {
			return "already_signed" as const;
		}
		if (gift.status !== "unclaimed") {
			return "not_unclaimed" as const;
		}
		const signature = giftSignatureOf(typed);
		const vouched =
			signature &&
			isSigned(signature) &&
			(await checkOf(ctx, profile._id, await hashOf(signature)));
		if (
			!(
				signature &&
				vouched &&
				vouched.expiresAt > Date.now() &&
				gift.createdAt >= vouched.checkedAt
			)
		) {
			return "not_checked" as const;
		}
		await ctx.db.patch("gifts", giftId, signature);
		await ctx.db.delete("gift_signature_checks", vouched._id);
		return "signed" as const;
	},
	returns: v.union(
		v.literal("signed"),
		v.literal("already_signed"),
		v.literal("not_checked"),
		v.literal("not_giver"),
		v.literal("not_unclaimed")
	),
});
