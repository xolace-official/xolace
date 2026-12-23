import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { type ActionCtx, internalMutation } from "../_generated/server";
import { itemWords, privateParts } from "../ai/kitWording";
import { checkPieceWords, type PieceWordsCheck } from "../ai/pieces/check";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { phraseCrisis } from "./care";
import { refused } from "./installItems";
import type { KitItem } from "./validators";

/** The check of a made kit's words before anyone else reads them (#1240). */

/** One version of a kit someone made. */
export interface CheckedKit {
	forWhen: string;
	items: readonly KitItem[];
	kitId: Id<"kits">;
	name: string;
	profileId: Id<"emotional_profiles">;
	versionId: Id<"kit_versions">;
}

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

/** Keeps that this version's words passed; nothing if they've saved another since. */
export const keepCheck = internalMutation({
	args: {
		flagged: v.optional(v.number()),
		kitId: v.id("kits"),
		versionId: v.id("kit_versions"),
	},
	handler: async (ctx, { flagged, kitId, versionId }) => {
		const { profile } = await requireAuth(ctx);
		const kit = await ctx.db.get("kits", kitId);
		if (
			kit?.makerUserId === profile._id &&
			(kit.liveVersionId === versionId || kit.pendingVersionId === versionId)
		) {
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
 * Checks every word that would go out by link or to the shelf, on the server,
 * whatever the app said while the kit was made (#1240, #1244). The "for when…" line is read on its own, as
 * the kit maker's check reads it, so a long kit can't drown it out. A crisis is
 * raised for the team too. Words that couldn't be checked don't go out; ones
 * only the wording read missed do, with the maker told.
 */
export async function checkWords(
	ctx: ActionCtx,
	kit: CheckedKit
): Promise<
	/** The parts that mention things only they know; unset when it couldn't be read. */
	| { flagged?: ReadonlySet<number>; ok: true }
	| { code: "content" | "crisis" | "unavailable"; ok: false }
> {
	const line = [kit.forWhen];
	const rest = [kit.name, ...kit.items.flatMap(itemWords)];
	if (!(await ctx.runMutation(internal.kits.wordsCheck.beginCheck, {}))) {
		const crisis = phraseCrisis([...line, ...rest].join("\n"));
		if (crisis) {
			await ctx.runMutation(internal.kits.care.raise, crisis);
		}
		return refused(crisis ? "crisis" : "unavailable");
	}
	const [ofLine, ofRest, flagged] = await Promise.all([
		safetyOf(line),
		safetyOf(rest),
		privateParts(ctx, kit.profileId, kit),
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
	await ctx.runMutation(internal.kits.wordsCheck.keepCheck, {
		flagged: flagged?.size,
		kitId: kit.kitId,
		versionId: kit.versionId,
	});
	return { flagged, ok: true };
}
