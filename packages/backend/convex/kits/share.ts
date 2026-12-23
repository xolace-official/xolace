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
import { requireAuth } from "../lib/auth";
import { safeguardActiveOn } from "../lib/offerSafeguard";
import { hourlyNow, queryNowArg } from "../lib/queryClock";
import { KIT_LIMITS } from "../lib/shared";
import { beingErased } from "../memory/items";
import {
	ESCALATION_HOLD_MS,
	escalatedRecently,
} from "../outreach/escalationHold";
import { ownReadyPiece } from "./draftSources";
import { closed, done, refused } from "./installItems";
import {
	kitLink,
	linkByShareId,
	linkedKit,
	newShareId,
	openLinkOf,
	withdrawLink,
} from "./links";
import { kitsEnabled } from "./switch";
import { carriesTakenDown, liveCarriesTakenDown } from "./takenWords";
import { kitItemValidator } from "./validators";
import { withdrawKit } from "./withdraw";
import { checkWords } from "./wordsCheck";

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

/** What stops a kit of theirs going out by link, or what's still to give or hear. */
const heldBack = [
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
	}),
] as const;
export const heldBackValidator = v.union(...heldBack);

const linkResult = v.union(
	v.object({
		/** What kind of kit went out, for the app's `kit_link_shared` (#1223). */
		kitSource,
		ok: v.literal(true),
		url: v.string(),
	}),
	...heldBack
);

/** A first name alone, never a full one. */
export const firstNameFits = (name: string): boolean =>
	name.length <= KIT_LIMITS.firstNameMaxChars && FIRST_NAME.test(name);

/** The maker's own pieces in this version they haven't agreed to send. */
export async function piecesToAgree(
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

/** A version of theirs, as it's checked and asked about before it goes out by link. */
export const madeKitValidator = v.object({
	/** Set once this version's words passed the safety check. */
	check: v.optional(v.object({ flagged: v.optional(v.number()) })),
	forWhen: v.string(),
	items: v.array(kitItemValidator),
	kitId: v.id("kits"),
	name: v.string(),
	needsName: v.boolean(),
	needsPiece: v.boolean(),
	profileId: v.id("emotional_profiles"),
	versionId: v.id("kit_versions"),
});
type MadeKit = Infer<typeof madeKitValidator>;

export async function madeKit(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Doc<"kit_versions">,
	profileId: Id<"emotional_profiles">
): Promise<MadeKit> {
	const { shareCheck } = kit;
	return {
		...(shareCheck?.versionId === version._id
			? { check: { flagged: shareCheck.flagged } }
			: {}),
		forWhen: version.forWhen,
		items: version.items,
		kitId: kit._id,
		name: version.name,
		needsName: kit.credit?.kind !== "person",
		needsPiece: (await piecesToAgree(ctx, kit, version, profileId)).length > 0,
		profileId,
		versionId: version._id,
	};
}

const targetResult = v.union(
	v.object({ kind: v.literal("closed") }),
	v.object({ kind: v.literal("open"), kitSource, shareId: v.string() }),
	/** On the shelf, reviewed: nothing to check or ask. */
	v.object({ kind: v.literal("listed"), kitId: v.id("kits") }),
	v.object({ kind: v.literal("made"), made: madeKitValidator })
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
		const theirs = kit.makerUserId === profile._id;
		// What was taken down goes to no one, in a remix either, until it's out (#1248).
		if (theirs && (await liveCarriesTakenDown(ctx, kit))) {
			return none;
		}
		if (kit.shelf === "none" && theirs) {
			const version =
				kit.liveVersionId &&
				(await ctx.db.get("kit_versions", kit.liveVersionId));
			return version
				? {
						kind: "made",
						made: await madeKit(ctx, kit, version, profile._id),
					}
				: none;
		}
		if (kit.shelf !== "listed") {
			// Someone else's link-only kit: the link they opened, and no other.
			return found.shareId
				? { kind: "open", kitSource: "link_only", shareId: found.shareId }
				: none;
		}
		if (kit.nothingLeft) {
			return none;
		}
		const open = await openLinkOf(ctx, kit._id);
		return open
			? { kind: "open", kitSource: "shelf", shareId: open.shareId }
			: { kind: "listed", kitId: kit._id };
	},
	returns: targetResult,
});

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
 * What a maker's own kit takes on as it goes out by link: their name and the
 * pieces they agreed to. Null when the version they shared isn't the last saved,
 * checked one any more, or something is still to ask.
 */
export async function agreedToShare(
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
		(kit.pendingVersionId ?? kit.liveVersionId) === versionId &&
		kit.shareCheck?.versionId === versionId
			? await ctx.db.get("kit_versions", versionId)
			: null;
	if (!version || (await carriesTakenDown(ctx, kit, version))) {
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

/**
 * Checks a version of theirs before it goes out by link, and says what stops it
 * or what they're still to give or hear; null when nothing is. A yes to the
 * wording counts (`acknowledged`) only once they've been told of this version's.
 */
export async function whatHoldsBack(
	ctx: ActionCtx,
	kit: MadeKit,
	{
		acknowledged,
		agreedPiece,
		firstName,
	}: { acknowledged?: boolean; agreedPiece?: boolean; firstName?: string }
): Promise<Infer<typeof heldBackValidator> | null> {
	if (firstName && !firstNameFits(firstName)) {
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
		flagged = read.flagged?.size;
	}
	const ask = {
		firstName: kit.needsName && !firstName,
		flagged: flagged ?? null,
		piece: kit.needsPiece && agreedPiece !== true,
	};
	const wordingHeard = ask.flagged === 0 || (told && acknowledged === true);
	return ask.firstName || ask.piece || !wordingHeard
		? { ask, code: "ask", ok: false }
		: null;
}

/** Someone may hold this version from now on; the first time counts. */
export async function markSent(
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
 * maker is still to give or hear (`whatHoldsBack`).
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
		const said = { acknowledged, agreedPiece, firstName };
		const { kitId: id, versionId } = kit.made;
		return (
			(await whatHoldsBack(ctx, kit.made, said)) ??
			(await opened(ctx, "link_only", {
				agreedPiece,
				firstName,
				kitId: id,
				versionId,
			}))
		);
	},
	returns: linkResult,
});

/**
 * Stop sharing a kit they made: its link never opens again, copies people have
 * stay, and sharing it later makes a new link. One on the shelf comes off it too
 * (`./withdraw.ts`, #1246), but only when that's what they were asked. Works with
 * kits switched off: a clean way out.
 */
export const stop = mutation({
	args: {
		kitId: v.string(),
		/** They were asked about the shelf: a kit that went up meanwhile stays there. */
		offShelf: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const id = ctx.db.normalizeId("kits", args.kitId);
		const kit = id ? await ctx.db.get("kits", id) : null;
		if (kit?.makerUserId !== profile._id) {
			return closed;
		}
		if (kit.shelf === "listed" && args.offShelf) {
			await withdrawKit(ctx, kit);
			return done;
		}
		if (kit.shelf === "none" && (await openLinkOf(ctx, kit._id))) {
			await withdrawLink(ctx, kit._id);
			return done;
		}
		return closed;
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
