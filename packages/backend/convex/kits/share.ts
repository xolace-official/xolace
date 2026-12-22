import type { FunctionArgs } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	action,
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { itemWords, privateMentions } from "../ai/kitWording";
import { checkPieceWords, type PieceWordsCheck } from "../ai/pieces/check";
import { requireAuth } from "../lib/auth";
import { safeguardActiveOn } from "../lib/offerSafeguard";
import { hourlyNow, queryNowArg } from "../lib/queryClock";
import { rateLimiter } from "../lib/rateLimits";
import { KIT_LIMITS } from "../lib/shared";
import { beingErased } from "../memory/items";
import { ESCALATION_HOLD_MS, escalatedRecently } from "../outreach/router";
import { phraseCrisis } from "./care";
import { ownReadyPiece } from "./draftSources";
import { closed, done } from "./installItems";
import {
	kitLink,
	linkByShareId,
	linkedKit,
	newShareId,
	openLinkOf,
	withdrawLink,
} from "./links";
import { kitsEnabled } from "./switch";
import { kitItemValidator } from "./validators";

/**
 * Sharing a kit by link (#1240). A shelf kit's link is for anyone to send. Any
 * other kit's link is its maker's: it goes out once its words have passed the
 * safety check, and once they've given a first name, agreed to send a piece of
 * theirs, and heard how much of it still mentions things only they know.
 */

const ID_TRIES = 3;
/** One word, so never a full name: no digits, links, handles or emoji. */
const FIRST_NAME = /^\p{L}[\p{L}\p{M}'’-]*$/u;

const askValidator = v.object({
	/** It needs the maker's first name. */
	firstName: v.boolean(),
	/**
	 * How many of its items, its name and its "for when…" line still mention
	 * things only they know; null when it couldn't be read.
	 */
	flagged: v.union(v.number(), v.null()),
	/** A piece of theirs goes with it, which they haven't agreed to yet. */
	piece: v.boolean(),
});

const kitSource = v.union(v.literal("shelf"), v.literal("link_only"));

const linkResult = v.union(
	v.object({
		/** What kind of kit went out, for the app's `kit_link_shared` (#1223). */
		kitSource,
		ok: v.literal(true),
		url: v.string(),
	}),
	v.object({ ask: askValidator, code: v.literal("ask"), ok: v.literal(false) }),
	v.object({
		/**
		 * `closed`: kits are off, or it isn't theirs to share. `crisis`: its words
		 * read as one; the app opens the care sheet. `content`: its words can't go
		 * out. `unavailable`: they couldn't be checked, or changed meanwhile.
		 */
		code: v.union(
			v.literal("closed"),
			v.literal("content"),
			v.literal("crisis"),
			v.literal("invalid_name"),
			v.literal("unavailable")
		),
		ok: v.literal(false),
	})
);

const refused = <C extends string>(code: C) => ({ code, ok: false as const });

/** The maker's own pieces in this version they haven't agreed to send. */
async function piecesToAgree(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Doc<"kit_versions">,
	profileId: Id<"emotional_profiles">
): Promise<string[]> {
	const pieces: string[] = [];
	for (const item of version.items) {
		if (
			item.kind === "piece" &&
			!kit.agreedPieces?.includes(item.contentKey) &&
			(await ownReadyPiece(ctx, profileId, item.contentKey))
		) {
			pieces.push(item.contentKey);
		}
	}
	return pieces;
}

const targetResult = v.union(
	v.object({ kind: v.literal("closed") }),
	v.object({ kind: v.literal("open"), kitSource, shareId: v.string() }),
	/** On the shelf, reviewed: nothing to check or ask. */
	v.object({ kind: v.literal("listed"), kitId: v.id("kits") }),
	v.object({
		/** Set once this version's words passed the safety check. */
		check: v.optional(v.object({ flagged: v.optional(v.number()) })),
		forWhen: v.string(),
		items: v.array(kitItemValidator),
		kind: v.literal("made"),
		kitId: v.id("kits"),
		name: v.string(),
		needsName: v.boolean(),
		needsPiece: v.boolean(),
		profileId: v.id("emotional_profiles"),
		versionId: v.id("kit_versions"),
	})
);

/** What they want to send: by its link, for whoever opened one, or by its id. */
async function kitToShare(
	ctx: QueryCtx,
	at: { kitId?: string; shareId?: string }
): Promise<{ kit: Doc<"kits">; shareId?: string } | null> {
	if (at.shareId !== undefined) {
		const linked = await linkedKit(ctx, at.shareId);
		return linked ? { kit: linked.kit, shareId: at.shareId } : null;
	}
	const id = at.kitId && ctx.db.normalizeId("kits", at.kitId);
	const kit = id ? await ctx.db.get("kits", id) : null;
	return kit ? { kit } : null;
}

export const target = internalQuery({
	args: { kitId: v.optional(v.string()), shareId: v.optional(v.string()) },
	handler: async (ctx, args): Promise<Infer<typeof targetResult>> => {
		const { profile } = await requireAuth(ctx);
		const none = { kind: "closed" as const };
		const found = kitsEnabled() ? await kitToShare(ctx, args) : null;
		if (!found) {
			return none;
		}
		const { kit } = found;
		if (kit.shelf === "none" && kit.makerUserId === profile._id) {
			const version =
				kit.liveVersionId &&
				(await ctx.db.get("kit_versions", kit.liveVersionId));
			if (!version) {
				return none;
			}
			const { shareCheck } = kit;
			return {
				...(shareCheck?.versionId === version._id
					? { check: { flagged: shareCheck.flagged } }
					: {}),
				forWhen: version.forWhen,
				items: version.items,
				kind: "made",
				kitId: kit._id,
				name: version.name,
				needsName: kit.credit?.kind !== "person",
				needsPiece:
					(await piecesToAgree(ctx, kit, version, profile._id)).length > 0,
				profileId: profile._id,
				versionId: version._id,
			};
		}
		if (kit.shelf !== "listed") {
			// Someone else's link-only kit: the link they opened, and no other.
			return found.shareId
				? { kind: "open", kitSource: "link_only", shareId: found.shareId }
				: none;
		}
		const open = await openLinkOf(ctx, kit._id);
		return open
			? { kind: "open", kitSource: "shelf", shareId: open.shareId }
			: { kind: "listed", kitId: kit._id };
	},
	returns: targetResult,
});

type Made = Extract<Infer<typeof targetResult>, { kind: "made" }>;

/** Whether the words may be checked: a few model calls, so a day has a limit. */
export const beginCheck = internalMutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const { ok } = await rateLimiter.limit(ctx, "kitShareCheck", {
			key: profile._id,
		});
		return ok;
	},
	returns: v.boolean(),
});

/** Keeps that this version's words passed; nothing if it's no longer the live one. */
export const keepCheck = internalMutation({
	args: {
		flagged: v.optional(v.number()),
		kitId: v.id("kits"),
		versionId: v.id("kit_versions"),
	},
	handler: async (ctx, { flagged, kitId, versionId }) => {
		const { profile } = await requireAuth(ctx);
		const kit = await ctx.db.get("kits", kitId);
		if (kit?.makerUserId === profile._id && kit.liveVersionId === versionId) {
			await ctx.db.patch("kits", kitId, {
				shareCheck: { flagged, versionId },
			});
		}
		return null;
	},
	returns: v.null(),
});

/** The safety check over some of the kit's words; a crisis phrase counts with it down. */
async function safetyOf(words: string[]): Promise<PieceWordsCheck> {
	const read = await checkPieceWords(words);
	if (read.kind !== "unavailable") {
		return read;
	}
	const crisis = phraseCrisis(words.join("\n"));
	return crisis ? { kind: "crisis", ...crisis } : read;
}

/**
 * Checks every word that would go out, on the server, whatever the app said
 * while the kit was made (#1240). The "for when…" line is read on its own, as
 * the kit maker's check reads it, so a long kit can't drown it out. A crisis is
 * raised for the team too. Words that couldn't be checked don't go out; ones
 * only the wording read missed do, with the maker told.
 */
async function checkWords(
	ctx: ActionCtx,
	kit: Made
): Promise<
	| { flagged?: number; ok: true }
	| { code: "content" | "crisis" | "unavailable"; ok: false }
> {
	const line = [kit.forWhen];
	const rest = [kit.name, ...kit.items.flatMap(itemWords)];
	if (!(await ctx.runMutation(internal.kits.share.beginCheck, {}))) {
		const crisis = phraseCrisis([...line, ...rest].join("\n"));
		if (crisis) {
			await ctx.runMutation(internal.kits.care.raise, crisis);
		}
		return refused(crisis ? "crisis" : "unavailable");
	}
	const [ofLine, ofRest, flagged] = await Promise.all([
		safetyOf(line),
		safetyOf(rest),
		privateMentions(ctx, kit.profileId, kit),
	]);
	const reads = [ofLine, ofRest];
	const crisis = reads.find((read) => read.kind === "crisis");
	if (crisis) {
		await ctx.runMutation(internal.kits.care.raise, { peak: crisis.peak });
		return refused("crisis");
	}
	if (reads.some((read) => read.kind === "content")) {
		return refused("content");
	}
	if (reads.some((read) => read.kind === "unavailable")) {
		return refused("unavailable");
	}
	await ctx.runMutation(internal.kits.share.keepCheck, {
		flagged,
		kitId: kit.kitId,
		versionId: kit.versionId,
	});
	return { flagged, ok: true };
}

const mintResult = v.union(
	v.object({ ok: v.literal(true), shareId: v.string() }),
	v.object({
		code: v.union(
			v.literal("closed"),
			v.literal("taken"),
			v.literal("unavailable")
		),
		ok: v.literal(false),
	})
);

/**
 * What a maker's own kit takes on as its link goes out: their name and the
 * pieces they agreed to. Null when the version they shared isn't the live,
 * checked one any more, or something is still to ask.
 */
async function agreedToShare(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	profileId: Id<"emotional_profiles">,
	said: {
		agreedPiece?: boolean;
		firstName?: string;
		versionId?: Id<"kit_versions">;
	}
): Promise<Pick<Doc<"kits">, "agreedPieces" | "credit"> | null> {
	const { agreedPiece, firstName, versionId } = said;
	const version =
		versionId &&
		kit.liveVersionId === versionId &&
		kit.shareCheck?.versionId === versionId
			? await ctx.db.get("kit_versions", versionId)
			: null;
	if (!version) {
		return null;
	}
	let { credit } = kit;
	if (credit?.kind !== "person") {
		credit = firstName ? { firstName, kind: "person" } : undefined;
	}
	const pieces = await piecesToAgree(ctx, kit, version, profileId);
	if (!credit || (pieces.length > 0 && !agreedPiece)) {
		return null;
	}
	return { agreedPieces: [...(kit.agreedPieces ?? []), ...pieces], credit };
}

/** Someone may hold this version from now on; the first time counts. */
async function markSent(
	ctx: MutationCtx,
	id: Id<"kit_versions"> | undefined,
	now: number
): Promise<void> {
	const version = id && (await ctx.db.get("kit_versions", id));
	if (version && version.sentAt === undefined) {
		await ctx.db.patch("kit_versions", version._id, { sentAt: now });
	}
}

/**
 * Opens the kit's link, or answers the one it has. Everything the action read
 * is read again: a kit taken off the shelf, a new version, or an account being
 * erased since gets no link.
 */
export const mint = internalMutation({
	args: {
		agreedPiece: v.optional(v.boolean()),
		firstName: v.optional(v.string()),
		kitId: v.id("kits"),
		shareId: v.string(),
		/** The version the maker shared; unset for a shelf kit. */
		versionId: v.optional(v.id("kit_versions")),
	},
	handler: async (ctx, args): Promise<Infer<typeof mintResult>> => {
		const { profile } = await requireAuth(ctx);
		const kit = kitsEnabled() ? await ctx.db.get("kits", args.kitId) : null;
		const theirs = kit?.shelf === "none" && kit.makerUserId === profile._id;
		if (
			!(kit && (theirs || kit.shelf === "listed")) ||
			(await beingErased(ctx, profile._id))
		) {
			return closed;
		}
		const agreed = theirs
			? await agreedToShare(ctx, kit, profile._id, args)
			: {};
		if (!agreed) {
			return refused("unavailable");
		}
		const open = await openLinkOf(ctx, kit._id);
		if (!open && (await linkByShareId(ctx, args.shareId))) {
			return refused("taken");
		}
		const now = Date.now();
		// `agreedToShare` held this version to be the live, checked one.
		const sent = theirs ? { sentVersionId: args.versionId } : {};
		for (const id of theirs ? [open?.sentVersionId, args.versionId] : []) {
			await markSent(ctx, id, now);
		}
		if (open) {
			await ctx.db.patch("kit_links", open._id, sent);
		} else {
			await ctx.db.insert("kit_links", {
				...sent,
				createdAt: now,
				kitId: kit._id,
				shareId: args.shareId,
			});
		}
		await ctx.db.patch("kits", kit._id, {
			...agreed,
			linkedAt: kit.linkedAt ?? now,
			withdrawnAt: undefined,
		});
		return { ok: true, shareId: open?.shareId ?? args.shareId };
	},
	returns: mintResult,
});

/** Makes the link with a fresh id, trying again should one be taken. */
async function opened(
	ctx: ActionCtx,
	source: Infer<typeof kitSource>,
	from: Omit<FunctionArgs<typeof internal.kits.share.mint>, "shareId">
): Promise<Infer<typeof linkResult>> {
	for (let tried = 0; tried < ID_TRIES; tried++) {
		const minted = await ctx.runMutation(internal.kits.share.mint, {
			...from,
			shareId: newShareId(),
		});
		if (minted.ok) {
			return { kitSource: source, ok: true, url: kitLink(minted.shareId) };
		}
		if (minted.code !== "taken") {
			return refused(minted.code);
		}
	}
	throw new Error("[kits] no free share id");
}

/**
 * The link to a kit, for the share sheet: the same one for everyone, for as
 * long as it's open. By `kitId`, for a shelf kit or one they made; by
 * `shareId`, for whoever opened a link and passes it on. `ask` says what the
 * maker is still to give or hear: a yes to the wording counts (`acknowledged`)
 * only once they've been told of this version's.
 */
export const link = action({
	args: {
		acknowledged: v.optional(v.boolean()),
		agreedPiece: v.optional(v.boolean()),
		firstName: v.optional(v.string()),
		kitId: v.optional(v.string()),
		shareId: v.optional(v.string()),
	},
	handler: async (ctx, args): Promise<Infer<typeof linkResult>> => {
		const { acknowledged, agreedPiece, kitId, shareId } = args;
		const kit = await ctx.runQuery(internal.kits.share.target, {
			kitId,
			shareId,
		});
		if (kit.kind === "closed") {
			return closed;
		}
		if (kit.kind === "open") {
			return { kitSource: kit.kitSource, ok: true, url: kitLink(kit.shareId) };
		}
		if (kit.kind === "listed") {
			return await opened(ctx, "shelf", { kitId: kit.kitId });
		}
		const firstName = args.firstName?.trim();
		if (
			firstName &&
			!(
				firstName.length <= KIT_LIMITS.firstNameMaxChars &&
				FIRST_NAME.test(firstName)
			)
		) {
			return refused("invalid_name");
		}
		// Words already checked aren't read again, unless their wording couldn't be
		// and the maker hasn't said to send it anyway.
		const told =
			kit.check !== undefined &&
			(kit.check.flagged !== undefined || acknowledged === true);
		let flagged = kit.check?.flagged;
		if (!told) {
			const read = await checkWords(ctx, kit);
			if (!read.ok) {
				return read;
			}
			({ flagged } = read);
		}
		const ask = {
			firstName: kit.needsName && !firstName,
			flagged: flagged ?? null,
			piece: kit.needsPiece && agreedPiece !== true,
		};
		const wordingHeard = ask.flagged === 0 || (told && acknowledged === true);
		if (ask.firstName || ask.piece || !wordingHeard) {
			return { ask, code: "ask", ok: false };
		}
		return await opened(ctx, "link_only", {
			agreedPiece,
			firstName,
			kitId: kit.kitId,
			versionId: kit.versionId,
		});
	},
	returns: linkResult,
});

/**
 * Stop sharing a kit they made: its link never opens again, copies people have
 * stay, and sharing it later makes a new link. Works with kits switched off: a
 * clean way out. A shelf kit's link closes with the kit's own withdrawal.
 */
export const stop = mutation({
	args: { kitId: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const id = ctx.db.normalizeId("kits", args.kitId);
		const kit = id ? await ctx.db.get("kits", id) : null;
		if (
			!(
				kit?.makerUserId === profile._id &&
				kit.shelf === "none" &&
				(await openLinkOf(ctx, kit._id))
			)
		) {
			return closed;
		}
		await withdrawLink(ctx, kit._id);
		return done;
	},
	returns: v.union(
		v.object({ ok: v.literal(true) }),
		v.object({ code: v.literal("closed"), ok: v.literal(false) })
	),
});

/** No safeguard holds a kit link back now. For at most three days (`linksOpen`). */
async function noSafeguardOn(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	clock: number | undefined
): Promise<boolean> {
	const now = hourlyNow(clock);
	const latest = await ctx.db
		.query("sessions")
		.withIndex("by_profile_time", (q) => q.eq("emotionalProfileId", profileId))
		.order("desc")
		.first();
	if (
		latest &&
		safeguardActiveOn(latest) &&
		latest.createdAt > now - ESCALATION_HOLD_MS
	) {
		return false;
	}
	return !(await escalatedRecently(ctx, profileId, now));
}

/**
 * Whether a kit link that came in may open now (#1194): not while the
 * safeguard is on, when it waits on the phone. For at most three days, so a
 * person who doesn't come back to a session isn't kept from it for good.
 *
 * It holds back the link's arrival, and only on the phone. `page.get` and
 * `install.add` don't check it, on purpose: a kit page they already have open
 * must not close under them, and the wait guards no one else's words.
 */
export const linksOpen = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		return await noSafeguardOn(ctx, profile._id, args.now);
	},
	returns: v.boolean(),
});

/**
 * Whether the app may ask for a kit link after a sign-in, with iOS's Paste
 * button (#1242): kits are switched on, and a link pasted now would open.
 */
export const asksForLink = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		return kitsEnabled() && (await noSafeguardOn(ctx, profile._id, args.now));
	},
	returns: v.boolean(),
});
