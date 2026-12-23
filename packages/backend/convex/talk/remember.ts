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
import { shownTool } from "../kits/installItems";
import { kitsEnabled } from "../kits/switch";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { talkPeakValidator } from "../lib/validators";
import { talkDirectnessValidator } from "../lib/voices";
import { matchedItemValidator } from "../memory/episodes";
import {
	kitLockHeld,
	type MemoryAccess,
	type MemorySetting,
	memoryAccess,
	memoryAccessValidator,
	memorySetting,
	openMemory,
	recall as recallMemory,
	recentMoments,
	recitable,
	settingUnchanged,
	talkTool,
} from "../memory/gate";
import {
	recallLine,
	renderMemory,
	renderRecall,
	renderTools,
	toolLine,
} from "./memory";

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

/**
 * Their tool block (#1250), which elevated or crisis Talk never shows (a turn
 * that raises it drops it too: `planTurn`). Each tool the last recall chose
 * is read again through the gate, so one forgotten, a kit item removed or a
 * kit switched off since leaves it, and its line is built from what is held
 * now.
 */
async function toolsBlock(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	now: number
): Promise<string> {
	const cached = session.talkSafety ? [] : (session.talkRecall?.tools ?? []);
	if (cached.length === 0) {
		return "";
	}
	const access = await memoryAccess(ctx, session.emotionalProfileId, "talk");
	const lines: string[] = [];
	for (const { id } of cached) {
		const held = await readTool(ctx, access, id, now);
		if (held) {
			lines.push(held.line);
		}
	}
	return renderTools(lines);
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
			tools: fresh ? await toolsBlock(ctx, session, clientNow(args.now)) : "",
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
			/** Their tool block (#1250), apart so a raising turn can drop it. */
			tools: v.optional(v.string()),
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
		return {
			access,
			surfaced: session.talkRecall.surfaced,
			tools: session.talkSafety === undefined,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			access: memoryAccessValidator,
			surfaced: v.array(v.string()),
			/** Whether to look for fitting tools: never in elevated or crisis Talk. */
			tools: v.optional(v.boolean()),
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
		const { matches, failed, tools } = await recallMemory(ctx, target.access, {
			currentSessionId: sessionId,
			exclude: target.surfaced,
			query,
			tools: target.tools === true,
		});
		if (failed) {
			return null;
		}
		await ctx.runMutation(internal.talk.remember.storeRecall, {
			matches,
			memoryGeneration: target.access.generation,
			sessionId,
			...(tools
				? { tools: tools.filter((t) => !t.weak).map((t) => t.id) }
				: {}),
		});
		return null;
	},
	returns: v.null(),
});

type ToolBlock = NonNullable<Doc<"sessions">["talkRecall"]>["tools"];

/** How many tools Talk's block shows at most. */
const TALK_TOOLS = 2;

/**
 * Talk's tool block for this turn (#1250): the tools that best fit, each read
 * again through the gate (their own, or a kit tool while kits are on and its
 * copy stands). One kit item a conversation: once a kit tool shows, no other
 * kit's or item's does after it. That rule applies before the cut to
 * `TALK_TOOLS`, so a place a kit item may not take goes to the next tool.
 */
async function toolBlock(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	ids: Id<"memory_items">[]
): Promise<{
	generation?: number;
	kitTool?: Id<"memory_items">;
	tools: NonNullable<ToolBlock>;
}> {
	const access = await memoryAccess(ctx, session.emotionalProfileId, "talk");
	// A lock on a chain since purged frees the conversation for another kit.
	const locked = session.talkKit?.toolId;
	let kitTool =
		locked && (await kitLockHeld(ctx, session.emotionalProfileId, locked))
			? locked
			: undefined;
	const tools: NonNullable<ToolBlock> = [];
	for (const id of ids) {
		if (tools.length >= TALK_TOOLS) {
			break;
		}
		const held = await readTool(ctx, access, id, Date.now());
		if (!held) {
			continue;
		}
		if (held.chain === undefined) {
			tools.push({ id, line: held.line });
			continue;
		}
		if (kitTool !== undefined && kitTool !== held.chain) {
			continue;
		}
		kitTool = held.chain;
		tools.push({ id, kit: true, line: held.line });
	}
	return {
		generation: access.generation,
		tools,
		...(kitTool ? { kitTool } : {}),
	};
}

/**
 * The conversation's kit lock, stamped with the memory generation each time
 * its item is shown. Memory off's sweep clears only locks stamped before
 * memory went off, so an item shown again once memory is back (a reopened
 * Talk, say) keeps its lock.
 */
function lockFor(
	session: Doc<"sessions">,
	block: { generation?: number; kitTool?: Id<"memory_items">; tools: ToolBlock }
): Doc<"sessions">["talkKit"] {
	const { generation, kitTool } = block;
	if (!kitTool) {
		return;
	}
	const shown = (block.tools ?? []).some((tool) => tool.kit);
	return !shown && session.talkKit?.toolId === kitTool
		? session.talkKit
		: { at: Date.now(), generation, toolId: kitTool };
}

/**
 * One tool as Talk's block shows it, read through the gate: their own, or a
 * kit tool (with its chain, for the one-kit-item rule) while kits are on and
 * its item is still installed. Null for one not offered, and for one from a kit
 * shared by link: no one at Xolace has read its words, and a stranger's words
 * never steer someone's Talk (#1240); nor from one that was delisted (#1247). It stays in "What helped?" and Tools.
 */
async function readTool(
	ctx: QueryCtx,
	access: MemoryAccess,
	id: Id<"memory_items">,
	now: number
): Promise<{ chain?: Id<"memory_items">; line: string } | null> {
	const tool = await talkTool(ctx, access, id, now);
	if (!tool?.tool) {
		return null;
	}
	const name = tool.tool.name ?? tool.text;
	const { whenToUse } = tool.tool;
	const shown = await shownTool(ctx, tool);
	if (
		!shown ||
		shown.keptFromAi ||
		(shown.kit !== undefined && !kitsEnabled())
	) {
		return null;
	}
	return shown.kit === undefined
		? { line: toolLine({ name, whenToUse }) }
		: {
				chain: tool.chainId ?? tool._id,
				line: toolLine({ kit: shown.kit, name, whenToUse }),
			};
}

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
		/** The tools that best fit, best first (#1250); absent keeps none. */
		tools: v.optional(v.array(v.id("memory_items"))),
	},
	handler: async (ctx, { sessionId, matches, memoryGeneration, tools }) => {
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
		const block = session.talkSafety
			? { kitTool: session.talkKit?.toolId, tools: [] }
			: await toolBlock(ctx, session, tools ?? []);
		await ctx.db.patch("sessions", sessionId, {
			talkKit: lockFor(session, block),
			talkRecall: {
				lines,
				surfaced: [...surfaced].slice(-MAX_SURFACED),
				tools: block.tools,
			},
		});
		return null;
	},
	returns: v.null(),
});
