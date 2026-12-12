import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import { shapeIntakeSignals } from "../ai/intakeSignals";
import { COMPANION_FALLBACK_NAME } from "../ai/prompts/companion";
import { talkCorrectionNote } from "../ai/prompts/memoryCorrections";
import { talkPeakValidator } from "../lib/validators";
import { talkDirectnessValidator } from "../lib/voices";
import { correctionValidator, correctSession } from "../memory/corrections";
import { matchedItemValidator } from "../memory/episodes";
import {
	type MemorySetting,
	memoryAccessValidator,
	memorySetting,
	openMemory,
	recall as recallMemory,
	recentMoments,
	recitable,
	settingUnchanged,
} from "../memory/gate";
import { recallLine, renderMemory, renderRecall } from "./memory";

// Read at talk start: the companion's preload (#598, #580).
const RECENT_MOMENTS = 5;
// Each turn's recall: the person's last lines, the top hits.
const RECALL_LINES = 2;
// Far past the hits a 15-min talk can surface.
const MAX_SURFACED = 300;

const MEMORY_OFF_TEXT = renderMemory(
	{ intake: null, memoryOn: false, moments: [], profile: null },
	0
);
// What a talk hears when its copy of memory is from before memory was last
// turned off or on: memory is on, and nothing is known yet.
const MEMORY_FRESH_TEXT = renderMemory(
	{ intake: null, memoryOn: true, moments: [], profile: null },
	0
);

/**
 * Whether a talk's copy of memory (`talkMemory`, `talkRecall`) may be served:
 * personal memory is on and the copy was made under the current generation.
 * A copy made before the generation was stamped counts only if memory was
 * never turned off or on since generations began and the talk started after
 * memory was last turned back on. Turning memory off clears live talks'
 * copies too (memory/purge.ts), but only the newest; this holds for any.
 */
export const talkCopyFresh = (
	session: Pick<Doc<"sessions">, "createdAt" | "talkMemoryGeneration">,
	setting: MemorySetting
) =>
	setting.personalMemory &&
	(session.talkMemoryGeneration === undefined
		? setting.generation === 0 && session.createdAt >= setting.since
		: session.talkMemoryGeneration === setting.generation);

/**
 * The talk's preload, plus whether recall runs, read through the memory gate:
 * memory off reads nothing of the person, and a crisis session is never one
 * of the moments. Steadiness and insights are never read. A reopening passes
 * its own session as `exclude`: its first half is the thread, not a past
 * moment. The Telegram reply reads the same preload as its own reader.
 */
export async function talkPreload(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number,
	opts: { exclude?: Id<"sessions">; reader?: "talk" | "telegram" } = {}
): Promise<{ generation: number; talkMemory: string; recall: boolean }> {
	const memory = await openMemory(ctx, profile._id, opts.reader ?? "talk");
	const { generation } = memory.access;
	if (!memory.access.personalMemory) {
		return { generation, recall: false, talkMemory: MEMORY_OFF_TEXT };
	}
	const moments = await recentMoments(ctx, memory.access, {
		exclude: opts.exclude,
		limit: RECENT_MOMENTS,
	});
	// First-timers only, as in buildSessionContext (ADR-0014).
	const intake =
		profile.sessionCount === 0
			? shapeIntakeSignals(
					await ctx.db
						.query("intake_responses")
						.withIndex("by_profile", (q) =>
							q.eq("emotionalProfileId", profile._id)
						)
						.unique()
				)
			: null;
	return {
		generation,
		recall: true,
		talkMemory: renderMemory(
			{
				intake,
				memoryOn: true,
				moments,
				profile: memory.profile,
			},
			now
		),
	};
}

/** The recall query: the person's last lines, when the talk ends on one. */
export function recallQuery(
	lines: { role: string; text: string }[]
): string | null {
	if (lines.at(-1)?.role !== "person") {
		return null;
	}
	return lines
		.filter((l) => l.role === "person")
		.slice(-RECALL_LINES)
		.map((l) => l.text)
		.join("\n");
}

/**
 * The endpoint's per-turn read: the preload (cached prefix) and the latest
 * recall (after it). `sessionId` arrives from ElevenLabs, untrusted: nothing
 * comes back without the talk's key.
 */
export const forTurn = internalQuery({
	args: { sessionId: v.string(), talkKey: v.string() },
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("sessions", args.sessionId);
		const session = id ? await ctx.db.get("sessions", id) : null;
		if (!session?.talkKey || session.talkKey !== args.talkKey) {
			return null;
		}
		// Rechecked each turn: memory turned off mid-talk (any device) stops the
		// past at once, and a copy from before it was turned back on stays unsaid.
		const setting = await memorySetting(ctx, session.emotionalProfileId);
		const fresh = talkCopyFresh(session, setting);
		let memory = MEMORY_OFF_TEXT;
		if (fresh) {
			memory = session.talkMemory ?? "";
		} else if (setting.personalMemory) {
			memory = MEMORY_FRESH_TEXT;
		}
		return {
			crisisLineSpoken: session.talkCrisisLineSpoken === true,
			memory,
			name: session.companionName ?? COMPANION_FALLBACK_NAME,
			person: {
				ask: session.askPersonName === true,
				name: session.personName ?? "",
			},
			recall: fresh ? turnRecall(session.talkRecall) : "",
			safety: session.talkSafety,
			style: {
				directness: session.talkDirectness,
				slowed: session.talkSlowed === true,
			},
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			crisisLineSpoken: v.boolean(),
			memory: v.string(),
			// Who the companion is this turn (#601).
			name: v.string(),
			// What it calls the person, and whether it asks first (#602).
			person: v.object({ ask: v.boolean(), name: v.string() }),
			recall: v.string(),
			// Safety rides the same read (#599): the talk's peak, and whether the crisis line was said.
			safety: v.optional(talkPeakValidator),
			// How it speaks this talk (#603).
			style: v.object({
				directness: v.optional(talkDirectnessValidator),
				slowed: v.boolean(),
			}),
		})
	),
});

/** What the turn hears after the preload: the recall, then any correction. */
function turnRecall(talkRecall: Doc<"sessions">["talkRecall"]): string {
	return [
		renderRecall(talkRecall?.lines ?? []),
		talkCorrectionNote(talkRecall?.corrected ?? []),
	]
		.filter(Boolean)
		.join("\n\n");
}

export const recallTarget = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (!session?.talkRecall || session.state !== "initiated") {
			return null;
		}
		const { access } = await openMemory(
			ctx,
			session.emotionalProfileId,
			"talk"
		);
		// A stale copy is never served (forTurn), so its recall would go unheard.
		if (!talkCopyFresh(session, access)) {
			return null;
		}
		return { access, surfaced: session.talkRecall.surfaced };
	},
	returns: v.union(
		v.null(),
		v.object({
			access: memoryAccessValidator,
			surfaced: v.array(v.string()),
		})
	),
});

/**
 * Scheduled by syncLines when the person speaks; its hits feed the next turn.
 * Their newest line (`said`) is read for corrections beside it (#1082); a
 * recall scheduled before that passes none and reads nothing for them.
 */
export const recall = internalAction({
	args: {
		query: v.string(),
		said: v.optional(v.string()),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { sessionId, query, said }) => {
		const target = await ctx.runQuery(internal.talk.remember.recallTarget, {
			sessionId,
		});
		if (!target) {
			return null;
		}
		const [{ matches, failed }, corrections] = await Promise.all([
			recallMemory(ctx, target.access, {
				currentSessionId: sessionId,
				exclude: target.surfaced,
				query,
			}),
			said ? correctSession(ctx, sessionId, said) : Promise.resolve([]),
		]);
		// No hits clears the last ones too: a turn only hears what its own lines
		// recalled. A failed search keeps them; a correction is heard once either way.
		await ctx.runMutation(internal.talk.remember.storeRecall, {
			corrections: corrections.length > 0 ? corrections : undefined,
			failed: failed || undefined,
			matches: failed ? [] : matches,
			memoryGeneration: target.access.generation,
			sessionId,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Keep a recall's hits for the next turn, rechecked in this transaction: the
 * recall is dropped if memory was turned off or on since it read (the
 * generation it passes), and each hit must still be a live `recitable`
 * session of this person.
 */
export const storeRecall = internalMutation({
	args: {
		/** What their line corrected (#1082), for the next turn only. */
		corrections: v.optional(v.array(correctionValidator)),
		/** The search failed (#1082): the last hits stay, only `corrections` change. */
		failed: v.optional(v.boolean()),
		matches: v.array(
			v.object({
				/** The memory item it was found by (#1078); absent from an older deploy. */
				item: v.optional(matchedItemValidator),
				key: v.string(),
				/** The calibrated 0 to 1 score (#1077); absent from an older deploy. */
				score: v.optional(v.number()),
				text: v.string(),
				/** A distant match, heard as one (#1077). */
				weak: v.optional(v.boolean()),
			})
		),
		/** The memory generation the recall read under (memory/gate.ts). */
		memoryGeneration: v.optional(v.number()),
		sessionId: v.id("sessions"),
	},
	handler: async (
		ctx,
		{ sessionId, matches, memoryGeneration, corrections, failed }
	) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (!session?.talkRecall || session.state !== "initiated") {
			return null;
		}
		const setting = await memorySetting(ctx, session.emotionalProfileId);
		if (!settingUnchanged(setting, memoryGeneration)) {
			return null;
		}
		if (failed) {
			await ctx.db.patch("sessions", sessionId, {
				talkRecall: { ...session.talkRecall, corrected: corrections },
			});
			return null;
		}
		const surfaced = new Set(session.talkRecall.surfaced);
		const lines = [];
		for (const m of matches) {
			// A concurrent recall surfaced it first.
			if (surfaced.has(m.key)) {
				continue;
			}
			const pastId = ctx.db.normalizeId("sessions", m.key);
			const past = pastId ? await ctx.db.get("sessions", pastId) : null;
			const live =
				past !== null &&
				past.emotionalProfileId === session.emotionalProfileId &&
				past.kept !== false &&
				recitable(setting, past);
			// Only a live, recitable session's key is kept as surfaced: no key of
			// a session that is gone, or that the gate won't recite, stays on it.
			if (!live) {
				continue;
			}
			surfaced.add(m.key);
			const line = recallLine(
				{
					createdAt: past.createdAt,
					entryType: past.entryType,
					item: m.item,
					text: m.text,
					weak: m.weak,
				},
				Date.now()
			);
			if (line) {
				lines.push(line);
			}
		}
		await ctx.db.patch("sessions", sessionId, {
			talkRecall: {
				corrected: corrections,
				lines,
				surfaced: [...surfaced].slice(-MAX_SURFACED),
			},
		});
		return null;
	},
	returns: v.null(),
});
