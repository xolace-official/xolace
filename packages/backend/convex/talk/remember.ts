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
import { checkInForTalk } from "../followUps/nextStep";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { talkPeakValidator } from "../lib/validators";
import { talkDirectnessValidator } from "../lib/voices";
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

const RECENT_MOMENTS = 5;
const RECALL_LINES = 2;
const MAX_SURFACED = 300;

const MEMORY_OFF_TEXT = renderMemory(
	{ intake: null, memoryOn: false, moments: [], profile: null },
	0
);
const MEMORY_FRESH_TEXT = renderMemory(
	{ intake: null, memoryOn: true, moments: [], profile: null },
	0
);

export const talkCopyFresh = (
	session: Pick<Doc<"sessions">, "createdAt" | "talkMemoryGeneration">,
	setting: MemorySetting
) =>
	setting.personalMemory &&
	(session.talkMemoryGeneration === undefined
		? setting.generation === 0 && session.createdAt >= setting.since
		: session.talkMemoryGeneration === setting.generation);

export async function talkPreload(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number,
	opts: { exclude?: Id<"sessions">; reader?: "talk" | "telegram" } = {}
): Promise<{ generation: number; talkMemory: string; recall: boolean }> {
	const memory = await openMemory(ctx, profile._id, opts.reader ?? "talk", now);
	const { generation } = memory.access;
	if (!memory.access.personalMemory) {
		return { generation, recall: false, talkMemory: MEMORY_OFF_TEXT };
	}
	const moments = await recentMoments(ctx, memory.access, {
		exclude: opts.exclude,
		limit: RECENT_MOMENTS,
	});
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

async function heldCopy(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	now: number
): Promise<string> {
	const copy = session.talkMemory ?? "";
	const checkIn = session.talkCheckIn;
	if (
		!checkIn ||
		(await checkInForTalk(ctx, session.emotionalProfileId, checkIn.cardId, now))
	) {
		return copy;
	}
	return copy.replace(`\n\n${checkIn.text}`, "");
}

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

export const forTurn = internalQuery({
	args: {
		now: queryNowArg,
		sessionId: v.string(),
		talkKey: v.string(),
	},
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("sessions", args.sessionId);
		const session = id ? await ctx.db.get("sessions", id) : null;
		if (!session?.talkKey || session.talkKey !== args.talkKey) {
			return null;
		}
		const setting = await memorySetting(ctx, session.emotionalProfileId);
		const fresh = talkCopyFresh(session, setting);
		let memory = MEMORY_OFF_TEXT;
		if (fresh) {
			memory = await heldCopy(ctx, session, clientNow(args.now));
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
			recall: fresh ? renderRecall(session.talkRecall?.lines ?? []) : "",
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
			name: v.string(),
			person: v.object({ ask: v.boolean(), name: v.string() }),
			recall: v.string(),
			safety: v.optional(talkPeakValidator),
			style: v.object({
				directness: v.optional(talkDirectnessValidator),
				slowed: v.boolean(),
			}),
		})
	),
});

export const recallTarget = internalQuery({
	args: { now: queryNowArg, sessionId: v.id("sessions") },
	handler: async (ctx, { now, sessionId }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (!session?.talkRecall || session.state !== "initiated") {
			return null;
		}
		const { access } = await openMemory(
			ctx,
			session.emotionalProfileId,
			"talk",
			clientNow(now)
		);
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

export const recall = internalAction({
	args: { query: v.string(), sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId, query }) => {
		const target = await ctx.runQuery(internal.talk.remember.recallTarget, {
			now: Date.now(),
			sessionId,
		});
		if (!target) {
			return null;
		}
		const { matches, failed } = await recallMemory(ctx, target.access, {
			currentSessionId: sessionId,
			exclude: target.surfaced,
			query,
		});
		if (failed) {
			return null;
		}
		await ctx.runMutation(internal.talk.remember.storeRecall, {
			matches,
			memoryGeneration: target.access.generation,
			sessionId,
		});
		return null;
	},
	returns: v.null(),
});

export const storeRecall = internalMutation({
	args: {
		matches: v.array(
			v.object({
				corrected: v.optional(v.array(v.string())),
				item: v.optional(matchedItemValidator),
				key: v.string(),
				score: v.optional(v.number()),
				text: v.string(),
				weak: v.optional(v.boolean()),
			})
		),
		memoryGeneration: v.optional(v.number()),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { sessionId, matches, memoryGeneration }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (!session?.talkRecall || session.state !== "initiated") {
			return null;
		}
		const setting = await memorySetting(ctx, session.emotionalProfileId);
		if (!settingUnchanged(setting, memoryGeneration)) {
			return null;
		}
		const surfaced = new Set(session.talkRecall.surfaced);
		const lines: string[] = [];
		for (const m of matches) {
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
			if (!live) {
				continue;
			}
			surfaced.add(m.key);
			const line = recallLine(
				{
					createdAt: past.createdAt,
					entryType: past.entryType,
					...(m.corrected ? { corrected: m.corrected } : {}),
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
			talkRecall: { lines, surfaced: [...surfaced].slice(-MAX_SURFACED) },
		});
		return null;
	},
	returns: v.null(),
});
