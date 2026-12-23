import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import { action, mutation, query } from "../_generated/server";
import { wordingFor } from "../ai/kitRewrite";
import { privateParts } from "../ai/kitWording";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { rateLimiter } from "../lib/rateLimits";
import { KIT_CAMPUSES, KIT_CONSENT_VERSIONS, KIT_REVIEW } from "../lib/shared";
import { appealResult } from "./appeal";
import { readsAsCrisis } from "./care";
import { closed, done, refused } from "./installItems";
import { clientNeeds } from "./read";
import { remixOf } from "./remix";
import { appealable, lastSent } from "./reviews";
import { firstNameFits, piecesToAgree } from "./share";
import {
	alreadyReviewed,
	kitToSubmit,
	submitRefusalValidator,
	whyNotSubmit,
} from "./submission";
import {
	clientNeedValidator,
	type KitCredit,
	kitWordingValidator,
	makerTypeValidator,
	remixOfValidator,
} from "./validators";
import { checkWords } from "./wordsCheck";

/**
 * Putting a kit on the shelf (#1244): the maker sees what will be public, gives
 * three consents and sends it; an admin decides (`../admin/kits.ts`). What's
 * sent is one version, which is what the reviewer sees and an approval lists.
 * While it waits the kit can't be edited (`make.ts`): the maker takes it back
 * to change it, and sends it again. A new version of a kit that's on the shelf
 * goes the same way, with the old one listed until it's approved (#1245).
 */

/** What the consent screen shows and asks. Null when the kit isn't theirs to submit. */
export const start = query({
	args: { kitId: v.string(), now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile, user } = await requireAuth(ctx);
		const found = await kitToSubmit(ctx, profile._id, args.kitId);
		if (!found) {
			return null;
		}
		const { kit, version } = found;
		const last = (await lastSent(ctx, kit._id))?.credit ?? kit.credit;
		const credit = last?.kind === "person" ? last : undefined;
		const remix = await remixOf(ctx, kit);
		const decided = await alreadyReviewed(ctx, found);
		const why =
			(await whyNotSubmit(
				ctx,
				{ profile, user },
				found,
				clientNow(args.now)
			)) ?? (decided ? "already_reviewed" : null);
		return {
			...(why ? { blocked: why } : {}),
			campuses: [...KIT_CAMPUSES],
			...(why === "rejected" && (await appealable(ctx, kit))
				? { canAppeal: true as const }
				: {}),
			...(credit
				? { credit: { campus: credit.campus, firstName: credit.firstName } }
				: {}),
			...(why === "already_reviewed" && decided?.creditHelps
				? { creditHelps: true }
				: {}),
			makerType: kit.makerType,
			needs: await clientNeeds(ctx, kit.needs),
			...(remix ? { remixOf: remix } : {}),
			...(kit.shelf === "listed" ? { update: true as const } : {}),
			hasPiece:
				(
					await piecesToAgree(
						ctx,
						{ ...kit, agreedPieces: [] },
						version,
						profile._id
					)
				).length > 0,
			versionId: version._id,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			/** Why it can't go now; the words are looked at apart (`wording`). */
			blocked: v.optional(submitRefusalValidator),
			campuses: v.array(v.string()),
			/** With `rejected`: they may still ask for another look (`appeal`). */
			canAppeal: v.optional(v.literal(true)),
			/** What they last gave, to start from. */
			credit: v.optional(
				v.object({ campus: v.optional(v.string()), firstName: v.string() })
			),
			/** With `already_reviewed`: another name or campus alone would do. */
			creditHelps: v.optional(v.boolean()),
			/** A piece of theirs is in it, so the licence covers that too. */
			hasPiece: v.boolean(),
			/** With its needs and credit, what the shelf shows besides its words. */
			makerType: makerTypeValidator,
			needs: v.array(clientNeedValidator),
			remixOf: v.optional(remixOfValidator),
			/** It's on the shelf already: this is a new version of it. */
			update: v.optional(v.literal(true)),
			versionId: v.id("kit_versions"),
		})
	),
});

const wordingResult = v.union(
	v.object({ ok: v.literal(true), wording: kitWordingValidator }),
	v.object({
		code: v.union(
			v.literal("closed"),
			v.literal("changed"),
			v.literal("too_many"),
			v.literal("unread"),
			submitRefusalValidator
		),
		ok: v.literal(false),
	})
);

/**
 * What still mentions things only the maker knows, for the consent screen to
 * have changed first. `unread` when it couldn't be read; `submit` reads it
 * again either way.
 */
export const wording = action({
	args: { kitId: v.string(), versionId: v.string() },
	handler: async (ctx, args): Promise<Infer<typeof wordingResult>> => {
		const found = await ctx.runQuery(internal.kits.submission.read, {
			...args,
			now: Date.now(),
		});
		if (!found.ok) {
			return refused(found.code);
		}
		const { kit } = found;
		const { ok } = await rateLimiter.limit(ctx, "kitShelfWording", {
			key: kit.profileId,
		});
		const flagged = ok
			? await privateParts(ctx, kit.profileId, kit)
			: undefined;
		if (!flagged) {
			return refused("unread");
		}
		return {
			ok: true,
			wording: await wordingFor(ctx, kit.profileId, kit, flagged),
		};
	},
	returns: wordingResult,
});

const submitResult = v.union(
	v.object({ ok: v.literal(true) }),
	v.object({
		/** Parts still mention things only they know: each must change first. */
		code: v.literal("kept_wording"),
		ok: v.literal(false),
		wording: kitWordingValidator,
	}),
	v.object({
		/**
		 * `closed`: kits are off, or it isn't theirs to submit. `changed`: it has a
		 * newer version than the one they were shown. `consent`: not all three
		 * were given, or to wording this server doesn't know. `crisis`: its words
		 * read as one; the app opens the care sheet. `content`: its words can't be
		 * public. `too_many`: past what they may send in a day. `unavailable`: its
		 * words couldn't be checked.
		 */
		code: v.union(
			v.literal("closed"),
			v.literal("changed"),
			v.literal("consent"),
			v.literal("content"),
			v.literal("crisis"),
			v.literal("invalid_name"),
			v.literal("too_many"),
			v.literal("unavailable"),
			submitRefusalValidator
		),
		ok: v.literal(false),
	})
);

/** The credit as the shelf shows it; null for a name or campus it can't show. */
function creditOf(said: {
	campus?: string;
	firstName: string;
}): KitCredit | null {
	const firstName = said.firstName.trim();
	const campus = KIT_CAMPUSES.find((known) => known === said.campus);
	return firstNameFits(firstName) && campus === said.campus
		? { firstName, kind: "person", ...(campus ? { campus } : {}) }
		: null;
}

/**
 * Send a kit for review. Everything is checked here, on the exact version,
 * whatever the app says or an earlier check found: who may submit, that what it
 * opens is there, and every word anyone would read. `checkWords` reads the
 * "for when…" line by itself, with the same check as `care.readsAsCrisis`, so
 * that one read stands for both. A crisis leaves no review: the team hears of
 * it, and the app opens the care sheet.
 */
export const submit = action({
	args: {
		/** The three consents (#1193), each asked on its own. */
		consents: v.object({
			/** Anyone on Xolace and anyone with the link will see it. */
			everyone: v.boolean(),
			/** It may reveal something about their health. */
			health: v.boolean(),
			/** Xolace may show it, their own piece in it too. */
			licence: v.boolean(),
		}),
		/** Which wording of them they were shown. */
		consentVersion: v.string(),
		credit: v.object({
			campus: v.optional(v.string()),
			firstName: v.string(),
		}),
		kitId: v.string(),
		versionId: v.string(),
	},
	handler: async (ctx, args): Promise<Infer<typeof submitResult>> => {
		const { consents, consentVersion, kitId, versionId } = args;
		const credit = creditOf(args.credit);
		if (!credit) {
			return refused("invalid_name");
		}
		if (
			!(
				consents.everyone &&
				consents.health &&
				consents.licence &&
				KIT_CONSENT_VERSIONS.some((known) => known === consentVersion)
			)
		) {
			return refused("consent");
		}
		const found = await ctx.runQuery(internal.kits.submission.read, {
			credit,
			kitId,
			now: Date.now(),
			versionId,
		});
		if (!found.ok) {
			return found;
		}
		const { kit } = found;
		const read = await checkWords(ctx, kit);
		if (!read.ok) {
			return read;
		}
		if (!read.flagged) {
			return refused("unavailable");
		}
		if (read.flagged.size > 0) {
			return {
				...refused("kept_wording"),
				wording: await wordingFor(ctx, kit.profileId, kit, read.flagged),
			};
		}
		return await ctx.runMutation(internal.kits.submission.record, {
			consentVersion,
			credit,
			kitId,
			versionId,
		});
	},
	returns: submitResult,
});

/**
 * Ask for another look at a rejection (#1245): once for each, decided by another
 * admin. Only the team reads the note. One that reads as a crisis sends nothing,
 * as a "for when…" line does: the team hears of it, and the app opens the care
 * sheet.
 */
export const appeal = action({
	args: { kitId: v.string(), note: v.string() },
	handler: async (ctx, args): Promise<Infer<typeof appealResult>> => {
		const { kitId } = args;
		const note = args.note.trim();
		const maxChars = KIT_REVIEW.appealNoteMaxChars;
		if (note.length === 0 || note.length > maxChars) {
			return refused("invalid");
		}
		// Before anything can refuse it: whoever writes this gets the care sheet,
		// also past a limit or with nothing left to appeal.
		if (await readsAsCrisis(ctx, note, maxChars)) {
			return refused("crisis");
		}
		const found = await ctx.runQuery(internal.kits.appeal.read, {
			kitId,
			now: Date.now(),
		});
		if (!found.ok) {
			return found;
		}
		return await ctx.runMutation(internal.kits.appeal.record, {
			kitId,
			note,
			reviewId: found.reviewId,
		});
	},
	returns: appealResult,
});

/**
 * Take a kit, or an appeal, back out of review, to change it or keep it: nobody decides on it,
 * and it leaves the Queue. The submission stays for staff, who may have read it
 * (`taken_back`). Works with kits switched off: a clean way out.
 */
export const takeBack = mutation({
	args: { kitId: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const id = ctx.db.normalizeId("kits", args.kitId);
		const kit = id ? await ctx.db.get("kits", id) : null;
		if (!(kit?.pendingReviewId && kit.makerUserId === profile._id)) {
			return closed;
		}
		await ctx.db.patch("kit_reviews", kit.pendingReviewId, {
			state: "taken_back",
		});
		await ctx.db.patch("kits", kit._id, { pendingReviewId: undefined });
		return done;
	},
	returns: v.union(
		v.object({ ok: v.literal(true) }),
		v.object({ code: v.literal("closed"), ok: v.literal(false) })
	),
});
