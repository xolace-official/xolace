import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { madeNumbersValidator, numbersOf } from "./howItsGoing";
import { sentLinkOf } from "./links";
import { neverShared } from "./neverShared";
import { type KitCard, kitCard, savedVersion } from "./read";
import { lastSent, openReviewOf } from "./reviews";
import { kitsEnabled } from "./switch";
import { newerVersion } from "./updates";
import { kitCardValidator } from "./validators";

/** More installed kits than anyone keeps. */
const INSTALLS_SHOWN = 100;
/** Taken-down kits are skipped, so read a little past what's shown. */
const INSTALLS_READ = 200;

/**
 * Your kits, under You: the kits they've installed, newest first, each as the
 * card of the version they have. `null` when kits are switched off, so the
 * app hides the row. Their copy of a kit they made is `madeByYou`: the app
 * draws it from `made` instead. `complete` says every
 * install of theirs was read, so the list leaves out only taken-down kits:
 * the app sweeps a kit's saved contacts only then (#1236). `update` is the quiet
 * badge for a newer version to look at (`install.updateSummary`): it stays until
 * they take it, and nothing else ever says so (#1243).
 */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const installed: {
			installId: Id<"kit_installs">;
			kit: KitCard;
			madeByYou?: true;
			update?: true;
		}[] = [];
		const newestFirst = ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_createdAt", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc");
		let read = 0;
		let complete = true;
		for await (const install of newestFirst) {
			read += 1;
			if (installed.length === INSTALLS_SHOWN || read > INSTALLS_READ) {
				complete = false;
				break;
			}
			const kit = await ctx.db.get("kits", install.kitId);
			const version = await ctx.db.get("kit_versions", install.versionId);
			if (kit && version && kit.shelf !== "taken_down") {
				installed.push({
					installId: install._id,
					kit: await kitCard(ctx, kit, version, { id: profile._id, install }),
					...(kit.makerUserId === profile._id
						? { madeByYou: true as const }
						: {}),
					...((await newerVersion(ctx, install, kit))
						? { update: true as const }
						: {}),
				});
			}
		}
		return { complete, installed };
	},
	returns: v.union(
		v.null(),
		v.object({
			complete: v.optional(v.boolean()),
			installed: v.array(
				v.object({
					installId: v.id("kit_installs"),
					kit: kitCardValidator,
					madeByYou: v.optional(v.literal(true)),
					update: v.optional(v.literal(true)),
				})
			),
		})
	),
});

/**
 * Where a made kit stands, worked out from its state fields: never stored. A
 * kit never shared is a draft; off the shelf, one with an open link is link
 * only and one they withdrew, from the shelf or by its link, is withdrawn. A review comes first, also
 * for a link-only kit: `in_review`, or `appeal` for a rejection they asked about,
 * then what it asked until they send the kit again. `taken_back` is one they sent
 * and took back, with nothing decided. "none" is anything else. A kit on the
 * shelf is `listed` but while a new version is reviewed (`update_in_review`, or
 * `appeal`) or something is asked of its maker (`changes_asked`): a rejected
 * update leaves it as it was (#1245). `content_gone` is one closed because
 * nothing in it opens any more. A delisted one is `delisted` until a fix of it is
 * in review, whatever that asked for: the page says.
 */
export async function madeState(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<string> {
	if (neverShared(kit)) {
		return "draft";
	}
	const onShelf = kit.shelf === "listed";
	if (!onShelf && kit.shelf !== "none" && kit.shelf !== "delisted") {
		return kit.shelf;
	}
	const review = await openReviewOf(ctx, kit);
	if (review?.state === "waiting") {
		if (review.appealOf) {
			return "appeal";
		}
		return onShelf ? "update_in_review" : "in_review";
	}
	if (kit.shelf === "delisted") {
		return kit.shelf;
	}
	if (onShelf && kit.nothingLeft) {
		return "content_gone";
	}
	if (onShelf) {
		return review?.state === "changes_asked" ? "changes_asked" : "listed";
	}
	if (review) {
		return review.state;
	}
	if (await sentLinkOf(ctx, kit._id)) {
		return "link_only";
	}
	if (kit.withdrawnAt !== undefined) {
		return "withdrawn";
	}
	return (await lastSent(ctx, kit._id)) ? "taken_back" : "none";
}

/**
 * "Kits you made", newest first, each as they last saved it and with where it stands. An app that
 * doesn't know a `state` shows none. `null` when kits are switched off.
 */
export const made = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const kits = await ctx.db
			.query("kits")
			.withIndex("by_maker", (q) => q.eq("makerUserId", profile._id))
			.order("desc")
			.take(INSTALLS_SHOWN);
		const shown: {
			kit: KitCard;
			numbers?: Infer<typeof madeNumbersValidator>;
			state: string;
		}[] = [];
		for (const kit of kits) {
			const version = await savedVersion(ctx, kit);
			if (version) {
				const numbers = await numbersOf(ctx, kit);
				shown.push({
					kit: await kitCard(ctx, kit, version, {
						id: profile._id,
						install: null,
					}),
					...(numbers ? { numbers } : {}),
					state: await madeState(ctx, kit),
				});
			}
		}
		return shown;
	},
	returns: v.union(
		v.null(),
		v.array(
			v.object({
				kit: kitCardValidator,
				/** Of one others could have added, as of Monday (#1254). */
				numbers: v.optional(madeNumbersValidator),
				state: v.string(),
			})
		)
	),
});

/**
 * The kits they have a copy of and the ones they made, by id: what a kit's card
 * on the shelf offers to do (#1237). Past the caps one can be missing; adding it
 * again just says they have it.
 */
export const ids = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return { installed: [], made: [] };
		}
		const installs = await ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_createdAt", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.take(INSTALLS_READ);
		const kits = await ctx.db
			.query("kits")
			.withIndex("by_maker", (q) => q.eq("makerUserId", profile._id))
			.order("desc")
			.take(INSTALLS_READ);
		return {
			installed: installs.map(({ kitId }) => kitId),
			made: kits.map(({ _id }) => _id),
		};
	},
	returns: v.object({
		installed: v.array(v.id("kits")),
		made: v.array(v.id("kits")),
	}),
});

/**
 * Whether they hold any installed kit, switched off or not (#1236): Settings ›
 * Privacy says kits stay with personal memory off, and they do even while kits
 * are off, so this answers then too.
 */
export const holdsAny = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const any = await ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_createdAt", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.first();
		return any !== null;
	},
	returns: v.boolean(),
});
