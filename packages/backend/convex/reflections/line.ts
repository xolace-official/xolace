import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { heldBack } from "../keptQuestions/hold";
import { MIRRORED } from "../keptQuestions/keep";
import { calmThroughout } from "../keptQuestions/offer";
import { requireSessionOwnership } from "../lib/auth";
import { hourlyNow, queryNowArg } from "../lib/queryClock";
import { authorTagFor } from "../lib/reflectionAuthor";
import { SIMILAR_INTENSITY } from "../lib/reflectionMatching";
import { isUnread } from "../lib/understandingVocab";
import { peerLineEnabled } from "./lineSwitch";

/**
 * The peer line: the one peer reflection the "You're not alone" card shows in place of its
 * own words, before anyone has asked to see others' (#1396). Everything that decides it is
 * here, and is asked again when the screen the card opens is.
 */

type Reflection = Doc<"reflections">;

/** Plenty to find one in. Past it, the card says what it always has. */
const ROWS_READ = 200;

interface Reader {
	authorTag: string;
	feels: Doc<"emotional_metadata">;
	profileId: Doc<"sessions">["emotionalProfileId"];
}

/** Who is reading, or null when this session shows no line, whatever there is to show. */
async function readerOf(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	now: number
): Promise<Reader | null> {
	const profileId = session.emotionalProfileId;
	// Without the key, their own can't be told from others'.
	const authorTag = await authorTagFor(profileId);
	if (!(peerLineEnabled() && authorTag && MIRRORED.has(session.state))) {
		return null;
	}
	const calm = await calmThroughout(ctx, session);
	if (!calm || (await heldBack(ctx, profileId, now))) {
		return null;
	}
	const feels = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.unique();
	return feels && !isUnread(feels) ? { authorTag, feels, profileId } : null;
}

const isClose = (r: Reflection, { feels }: Reader) =>
	r.primaryEmotion === feels.primaryEmotion &&
	Math.abs(r.intensity - feels.intensity) <= SIMILAR_INTENSITY &&
	r.thematicTags.some((tag) => feels.thematicTags.includes(tag));

/** Reported by anyone, or hidden by them. */
async function setAside(
	ctx: QueryCtx,
	r: Reflection,
	{ profileId }: Reader
): Promise<boolean> {
	const report = await ctx.db
		.query("reflection_reports")
		.withIndex("by_reflection", (q) => q.eq("reflectionId", r._id))
		.first();
	const hide = await ctx.db
		.query("reflection_hides")
		.withIndex("by_emotionalProfileId_and_reflectionId", (q) =>
			q.eq("emotionalProfileId", profileId).eq("reflectionId", r._id)
		)
		.first();
	return report !== null || hide !== null;
}

const mayShow = async (ctx: QueryCtx, r: Reflection, reader: Reader) =>
	r.mayBeLine === true &&
	!r.isSeed &&
	r.status === "active" &&
	r.authorTag !== undefined &&
	r.authorTag !== reader.authorTag &&
	isClose(r, reader) &&
	!(await setAside(ctx, r, reader));

/** The closest in intensity that may be shown, the newest of those. */
async function pickLine(
	ctx: QueryCtx,
	reader: Reader
): Promise<Reflection | null> {
	const { intensity, primaryEmotion } = reader.feels;
	let read = 0;
	for (let apart = 0; apart <= SIMILAR_INTENSITY; apart++) {
		for (const at of new Set([intensity - apart, intensity + apart])) {
			const rows = ctx.db
				.query("reflections")
				.withIndex(
					"by_mayBeLine_and_primaryEmotion_and_status_and_intensity",
					(q) =>
						q
							.eq("mayBeLine", true)
							.eq("primaryEmotion", primaryEmotion)
							.eq("status", "active")
							.eq("intensity", at)
				)
				.order("desc");
			for await (const row of rows) {
				if (await mayShow(ctx, row, reader)) {
					return row;
				}
				read += 1;
				if (read >= ROWS_READ) {
					return null;
				}
			}
		}
	}
	return null;
}

/** The line this session's card showed, if it may still be shown to them. */
export async function stillLineFor(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	lineId: string,
	now: number
): Promise<Reflection | null> {
	const id = ctx.db.normalizeId("reflections", lineId);
	const row = id && (await ctx.db.get("reflections", id));
	const reader = row && (await readerOf(ctx, session, now));
	return reader && (await mayShow(ctx, row, reader)) ? row : null;
}

/** A line for this session's card, or null for none. */
export const get = query({
	args: {
		/** The one on screen: whether it may stay, never another in its place. */
		lineId: v.optional(v.string()),
		now: queryNowArg,
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { lineId, sessionId, ...args }) => {
		const { session } = await requireSessionOwnership(ctx, sessionId);
		const now = hourlyNow(args.now);
		let line: Reflection | null;
		if (lineId) {
			line = await stillLineFor(ctx, session, lineId, now);
		} else {
			const reader = await readerOf(ctx, session, now);
			line = reader && (await pickLine(ctx, reader));
		}
		return line && { id: line._id, text: line.displayText };
	},
	returns: v.union(
		v.object({ id: v.id("reflections"), text: v.string() }),
		v.null()
	),
});
