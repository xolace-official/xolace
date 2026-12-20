import { vOnCompleteArgs } from "@convex-dev/workpool";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { MEMORY_ITEMS_MODEL } from "../ai/memoryItems";
import { MEMORY_PROFILE_MODEL } from "../ai/memoryProfile";
import { ingestEpisode } from "../episodicMemory";
import { MEMORY_BACKFILL_MAX_NAMED_USERS } from "../lib/shared";
import { costNanos, EMBEDDING_MODEL } from "./costPrices";
import { memorySetting } from "./gate";
import { extractSessions, queueNextParts, SESSIONS_PER_CALL } from "./items";
import { memoryPool } from "./pools";
import { backfillable } from "./readMarks";

const DAY = 24 * 60 * 60 * 1000;

const BACKFILL_DAYS = 90;

const SETTLE_MS = 60 * 60 * 1000;

const PACE_MS = 2000;

const SCAN_PAGE = 200;

const STEP_SCAN = 100;

const MAX_TALK_PARTS = 10;

export const MAX_NAMED_USERS = MEMORY_BACKFILL_MAX_NAMED_USERS;

const refusal = (code: string, message: string) =>
	new ConvexError({ code, message });

const SESSION_CHARS = 6000;

const CHARS_PER_TOKEN = 4;

const CALL_OVERHEAD = { input: 2500, output: 400 };

const BUILD_CALL = { input: 3000, output: 800 };

const ITEM_TOKENS_PER_SESSION = 60;

const stateValidator = v.union(
	v.literal("finding"),
	v.literal("counting"),
	v.literal("ready"),
	v.literal("running"),
	v.literal("paused"),
	v.literal("stalled"),
	v.literal("done")
);

export const backfillStatusValidator = v.object({
	backfillId: v.id("memory_backfills"),
	calls: v.number(),
	createdAt: v.number(),
	estimate: v.object({
		dollars: v.number(),
		embeddingTokens: v.number(),
		inputTokens: v.number(),
		outputTokens: v.number(),
	}),
	finishedAt: v.optional(v.number()),
	lastError: v.optional(v.string()),
	requestedBy: v.optional(v.string()),
	scope: v.union(v.literal("active"), v.literal("users")),
	sessions: v.number(),
	sessionsDone: v.number(),
	since: v.number(),
	startedAt: v.optional(v.number()),
	state: stateValidator,
	until: v.number(),
	users: v.number(),
	usersDone: v.number(),
	usersSkipped: v.number(),
});

const NANOS_PER_DOLLAR = 1e9;

export function backfillStatus(run: Doc<"memory_backfills">) {
	const { estimate } = run;
	return {
		backfillId: run._id,
		calls: run.calls,
		createdAt: run.createdAt,
		estimate: {
			dollars: estimate.nanos / NANOS_PER_DOLLAR,
			embeddingTokens: estimate.embeddingTokens,
			inputTokens: estimate.inputTokens,
			outputTokens: estimate.outputTokens,
		},
		...(run.finishedAt === undefined ? {} : { finishedAt: run.finishedAt }),
		...(run.lastError === undefined ? {} : { lastError: run.lastError }),
		...(run.requestedBy === undefined ? {} : { requestedBy: run.requestedBy }),
		scope: run.scope,
		sessions: run.sessions,
		sessionsDone: run.sessionsDone,
		since: run.since,
		...(run.startedAt === undefined ? {} : { startedAt: run.startedAt }),
		state: run.state,
		until: run.until,
		users: run.users,
		usersDone: run.usersDone,
		usersSkipped: run.usersSkipped ?? 0,
	};
}

export async function planRun(
	ctx: MutationCtx,
	args: {
		profileIds?: Id<"emotional_profiles">[];
		fullHistory?: boolean;
		requestedBy?: string;
	}
): Promise<Id<"memory_backfills">> {
	const named = args.profileIds;
	if (args.fullHistory && !named) {
		throw refusal(
			"invalid_args",
			"A full history is read only for users named."
		);
	}
	if (named && (named.length === 0 || named.length > MAX_NAMED_USERS)) {
		throw refusal("invalid_args", `Name 1 to ${MAX_NAMED_USERS} users.`);
	}
	const now = Date.now();
	const backfillId = await ctx.db.insert("memory_backfills", {
		calls: 0,
		chain: 0,
		createdAt: now,
		estimate: { embeddingTokens: 0, inputTokens: 0, nanos: 0, outputTokens: 0 },
		...(args.requestedBy ? { requestedBy: args.requestedBy } : {}),
		scope: named ? "users" : "active",
		sessions: 0,
		sessionsDone: 0,
		since: args.fullHistory ? 0 : now - BACKFILL_DAYS * DAY,
		state: named ? "counting" : "finding",
		until: now - SETTLE_MS,
		users: 0,
		usersDone: 0,
	});
	for (const profileId of new Set(named ?? [])) {
		if (await ctx.db.get("emotional_profiles", profileId)) {
			await addUser(ctx, backfillId, profileId);
		}
	}
	await ctx.scheduler.runAfter(
		0,
		named ? internal.memory.backfill.count : internal.memory.backfill.find,
		{ backfillId }
	);
	return backfillId;
}

export const plan = internalMutation({
	args: {
		fullHistory: v.optional(v.boolean()),
		profileIds: v.optional(v.array(v.id("emotional_profiles"))),
	},
	handler: async (ctx, args) => await planRun(ctx, args),
	returns: v.id("memory_backfills"),
});

async function addUser(
	ctx: MutationCtx,
	backfillId: Id<"memory_backfills">,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const there = await ctx.db
		.query("memory_backfill_users")
		.withIndex("by_backfillId_and_emotionalProfileId", (q) =>
			q.eq("backfillId", backfillId).eq("emotionalProfileId", profileId)
		)
		.unique();
	if (!there) {
		await ctx.db.insert("memory_backfill_users", {
			backfillId,
			emotionalProfileId: profileId,
			sessions: 0,
			sessionsDone: 0,
			state: "counting",
		});
	}
}

export const find = internalMutation({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		const run = await ctx.db.get("memory_backfills", backfillId);
		if (run?.state !== "finding") {
			return null;
		}
		const page = await ctx.db
			.query("sessions")
			.withIndex("by_date", (q) =>
				q.gte("createdAt", run.since).lt("createdAt", run.until)
			)
			.paginate({ cursor: run.findCursor ?? null, numItems: SCAN_PAGE });
		for (const profileId of new Set(
			page.page.map((s) => s.emotionalProfileId)
		)) {
			await addUser(ctx, backfillId, profileId);
		}
		if (page.isDone) {
			await ctx.db.patch("memory_backfills", backfillId, {
				findCursor: undefined,
				state: "counting",
			});
			await ctx.scheduler.runAfter(0, internal.memory.backfill.count, {
				backfillId,
			});
		} else {
			await ctx.db.patch("memory_backfills", backfillId, {
				findCursor: page.continueCursor,
			});
			await ctx.scheduler.runAfter(0, internal.memory.backfill.find, {
				backfillId,
			});
		}
		return null;
	},
	returns: v.null(),
});

const sessionsOf = (
	ctx: QueryCtx,
	run: Doc<"memory_backfills">,
	user: Doc<"memory_backfill_users">
) =>
	ctx.db.query("sessions").withIndex("by_profile_time", (q) => {
		const mine = q.eq("emotionalProfileId", user.emotionalProfileId);
		return (
			user.after === undefined
				? mine.gte("createdAt", run.since)
				: mine.gt("createdAt", user.after)
		).lt("createdAt", run.until);
	});

function sizeOf(session: Doc<"sessions">): { words: number; parts: number } {
	const chars =
		(session.rawInput?.length ?? 0) + (session.mirrorText?.length ?? 0);
	const talk = session.entryType === "talk";
	return {
		parts: talk ? Math.max(1, Math.ceil(chars / SESSION_CHARS)) : 1,
		words: Math.ceil(
			(talk ? chars : Math.min(chars, SESSION_CHARS)) / CHARS_PER_TOKEN
		),
	};
}

export const count = internalMutation({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		const run = await ctx.db.get("memory_backfills", backfillId);
		if (run?.state !== "counting") {
			return null;
		}
		const user = await ctx.db
			.query("memory_backfill_users")
			.withIndex("by_backfillId_and_state", (q) =>
				q.eq("backfillId", backfillId).eq("state", "counting")
			)
			.first();
		if (!user) {
			await ctx.db.patch("memory_backfills", backfillId, { state: "ready" });
			return null;
		}
		const setting = await memorySetting(ctx, user.emotionalProfileId);
		const page = setting.personalMemory
			? await sessionsOf(ctx, run, user).take(SCAN_PAGE)
			: [];
		let found = 0;
		let words = 0;
		let laterParts = 0;
		for (const session of page) {
			if (await backfillable(ctx, session, setting.since)) {
				const size = sizeOf(session);
				found += 1;
				words += size.words;
				laterParts += size.parts - 1;
			}
		}
		const sessions = user.sessions + found;
		const more = page.length === SCAN_PAGE;
		const counted = !more && sessions > 0;
		let state: Doc<"memory_backfill_users">["state"] = "counting";
		if (!more) {
			state = counted ? "waiting" : "done";
		}
		await ctx.db.patch("memory_backfill_users", user._id, {
			after: more ? page.at(-1)?.createdAt : undefined,
			sessions,
			state,
		});
		const calls =
			laterParts + (counted ? Math.ceil(sessions / SESSIONS_PER_CALL) : 0);
		await ctx.db.patch("memory_backfills", backfillId, {
			calls: run.calls + calls,
			estimate: addEstimate(run.estimate, {
				builds: counted ? 1 : 0,
				calls,
				sessions: found,
				words,
			}),
			sessions: run.sessions + found,
			users: run.users + (counted ? 1 : 0),
		});
		await ctx.scheduler.runAfter(0, internal.memory.backfill.count, {
			backfillId,
		});
		return null;
	},
	returns: v.null(),
});

function addEstimate(
	estimate: Doc<"memory_backfills">["estimate"],
	add: { calls: number; sessions: number; words: number; builds: number }
): Doc<"memory_backfills">["estimate"] {
	const extraction = {
		inputTokens: add.words + add.calls * CALL_OVERHEAD.input,
		outputTokens: add.calls * CALL_OVERHEAD.output,
	};
	const build = {
		inputTokens: add.builds * BUILD_CALL.input,
		outputTokens: add.builds * BUILD_CALL.output,
	};
	const embeddingTokens = add.words + add.sessions * ITEM_TOKENS_PER_SESSION;
	const nanos =
		(costNanos(MEMORY_ITEMS_MODEL, extraction) ?? 0) +
		(costNanos(MEMORY_PROFILE_MODEL, build) ?? 0) +
		(costNanos(EMBEDDING_MODEL, { inputTokens: embeddingTokens }) ?? 0);
	return {
		embeddingTokens: estimate.embeddingTokens + embeddingTokens,
		inputTokens:
			estimate.inputTokens + extraction.inputTokens + build.inputTokens,
		nanos: estimate.nanos + nanos,
		outputTokens:
			estimate.outputTokens + extraction.outputTokens + build.outputTokens,
	};
}

export const status = internalQuery({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		const run = await ctx.db.get("memory_backfills", backfillId);
		return run ? backfillStatus(run) : null;
	},
	returns: v.union(v.null(), backfillStatusValidator),
});

async function queueStep(
	ctx: MutationCtx,
	run: Pick<Doc<"memory_backfills">, "_id" | "chain">,
	runAfter: number
): Promise<void> {
	const context = { backfillId: run._id, chain: run.chain };
	await ctx.db.patch("memory_backfills", run._id, { stepChain: run.chain });
	await memoryPool.enqueueAction(ctx, internal.memory.backfill.step, context, {
		context,
		onComplete: internal.memory.backfill.stepDone,
		runAfter,
	});
}

async function anotherRunning(
	ctx: QueryCtx,
	backfillId: Id<"memory_backfills">
): Promise<boolean> {
	const running = await ctx.db
		.query("memory_backfills")
		.withIndex("by_state", (q) => q.eq("state", "running"))
		.first();
	return running !== null && running._id !== backfillId;
}

export async function startOrResume(
	ctx: MutationCtx,
	backfillId: Id<"memory_backfills">,
	from: Doc<"memory_backfills">["state"][]
): Promise<void> {
	const run = await ctx.db.get("memory_backfills", backfillId);
	if (!run) {
		throw refusal("backfill_not_found", "No such backfill.");
	}
	if (!from.includes(run.state)) {
		throw refusal("backfill_state", `The backfill is ${run.state}.`);
	}
	if (await anotherRunning(ctx, backfillId)) {
		throw refusal(
			"backfill_running",
			"Another backfill is running: pause it first."
		);
	}
	const chain = run.chain + 1;
	await ctx.db.patch("memory_backfills", backfillId, {
		chain,
		lastError: undefined,
		...(run.startedAt === undefined ? { startedAt: Date.now() } : {}),
		state: "running",
	});
	if (run.stepChain === undefined) {
		await queueStep(ctx, { _id: backfillId, chain }, 0);
	}
}

const holdsRun = (run: Doc<"memory_backfills">, chain: number) =>
	(run.stepChain ?? run.chain) === chain;

export const resumeArgs = {
	backfillId: v.id("memory_backfills"),
	skipUser: v.optional(v.boolean()),
};

export async function resumeRun(
	ctx: MutationCtx,
	{
		backfillId,
		skipUser,
	}: { backfillId: Id<"memory_backfills">; skipUser?: boolean }
): Promise<void> {
	const run = await ctx.db.get("memory_backfills", backfillId);
	if (skipUser && run?.state === "stalled") {
		const stuck = await ctx.db
			.query("memory_backfill_users")
			.withIndex("by_backfillId_and_state", (q) =>
				q.eq("backfillId", backfillId).eq("state", "waiting")
			)
			.first();
		if (stuck) {
			await ctx.db.patch("memory_backfill_users", stuck._id, {
				state: "skipped",
			});
			await ctx.db.patch("memory_backfills", backfillId, {
				usersSkipped: (run.usersSkipped ?? 0) + 1,
			});
		}
	}
	await startOrResume(ctx, backfillId, ["paused", "stalled"]);
}

export async function pauseRun(
	ctx: MutationCtx,
	backfillId: Id<"memory_backfills">
): Promise<void> {
	const run = await ctx.db.get("memory_backfills", backfillId);
	if (run?.state !== "running") {
		throw refusal("backfill_state", "The backfill is not running.");
	}
	await ctx.db.patch("memory_backfills", backfillId, {
		chain: run.chain + 1,
		state: "paused",
	});
}

export const start = internalMutation({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		await startOrResume(ctx, backfillId, ["ready"]);
		return null;
	},
	returns: v.null(),
});

export const pause = internalMutation({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		await pauseRun(ctx, backfillId);
		return null;
	},
	returns: v.null(),
});

export const resume = internalMutation({
	args: resumeArgs,
	handler: async (ctx, args) => {
		await resumeRun(ctx, args);
		return null;
	},
	returns: v.null(),
});

const chainArgs = {
	backfillId: v.id("memory_backfills"),
	chain: v.number(),
};

export const nextWork = internalQuery({
	args: chainArgs,
	handler: async (ctx, { backfillId, chain }) => {
		const run = await ctx.db.get("memory_backfills", backfillId);
		if (
			!(run?.state === "running" && run.chain === chain && holdsRun(run, chain))
		) {
			return null;
		}
		const user = await ctx.db
			.query("memory_backfill_users")
			.withIndex("by_backfillId_and_state", (q) =>
				q.eq("backfillId", backfillId).eq("state", "waiting")
			)
			.first();
		if (!user) {
			return { user: null };
		}
		const setting = await memorySetting(ctx, user.emotionalProfileId);
		const page = setting.personalMemory
			? await sessionsOf(ctx, run, user).take(STEP_SCAN)
			: [];
		const sessionIds: Id<"sessions">[] = [];
		let { after } = user;
		for (const session of page) {
			if (sessionIds.length === SESSIONS_PER_CALL) {
				break;
			}
			after = session.createdAt;
			if (await backfillable(ctx, session, setting.since)) {
				sessionIds.push(session._id);
			}
		}
		return {
			user: {
				...(after === undefined ? {} : { after }),
				done:
					page.length < STEP_SCAN &&
					(page.length === 0 || after === page.at(-1)?.createdAt),
				from: user.after ?? null,
				id: user._id,
				profileId: user.emotionalProfileId,
				sessionIds,
			},
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			user: v.union(
				v.null(),
				v.object({
					after: v.optional(v.number()),
					done: v.boolean(),
					from: v.union(v.number(), v.null()),
					id: v.id("memory_backfill_users"),
					profileId: v.id("emotional_profiles"),
					sessionIds: v.array(v.id("sessions")),
				})
			),
		})
	),
});

export const step = internalAction({
	args: chainArgs,
	handler: async (ctx, args) => {
		const work = await ctx.runQuery(internal.memory.backfill.nextWork, args);
		if (!work?.user) {
			return null;
		}
		const { profileId, sessionIds } = work.user;
		if (sessionIds.length > 0) {
			for (const sessionId of sessionIds) {
				await ingestEpisode(ctx, sessionId, {
					feature: "backfill",
					replacePrior: true,
				});
			}
			let more = await extractSessions(ctx, profileId, sessionIds, {
				backfill: true,
			});
			for (let part = 1; more.length > 0 && part < MAX_TALK_PARTS; part++) {
				try {
					more = await extractSessions(ctx, profileId, more, {
						backfill: true,
					});
				} catch (error) {
					await queueNextParts(ctx, more, true);
					throw error;
				}
			}
			await queueNextParts(ctx, more, true);
		}
		await ctx.runMutation(internal.memory.backfill.advance, {
			...args,
			...(work.user.after === undefined ? {} : { after: work.user.after }),
			done: work.user.done,
			from: work.user.from,
			read: sessionIds.length,
			userId: work.user.id,
		});
		return null;
	},
	returns: v.null(),
});

export const advance = internalMutation({
	args: {
		...chainArgs,
		after: v.optional(v.number()),
		done: v.boolean(),
		from: v.optional(v.union(v.number(), v.null())),
		read: v.number(),
		userId: v.id("memory_backfill_users"),
	},
	handler: async (ctx, args) => {
		const run = await ctx.db.get("memory_backfills", args.backfillId);
		const user = await ctx.db.get("memory_backfill_users", args.userId);
		if (
			!(run && user && user.state === "waiting" && holdsRun(run, args.chain)) ||
			(args.from !== undefined && (user.after ?? null) !== args.from)
		) {
			return null;
		}
		await ctx.db.patch("memory_backfill_users", user._id, {
			after: args.after,
			sessionsDone: user.sessionsDone + args.read,
			...(args.done ? { state: "done" as const } : {}),
		});
		await ctx.db.patch("memory_backfills", run._id, {
			sessionsDone: run.sessionsDone + args.read,
			usersDone: run.usersDone + (args.done ? 1 : 0),
		});
		return null;
	},
	returns: v.null(),
});

const ERROR_CHARS = 500;

export const stepDone = internalMutation({
	args: vOnCompleteArgs(v.object(chainArgs)),
	handler: async (ctx, { context, result }) => {
		const run = await ctx.db.get("memory_backfills", context.backfillId);
		if (!(run && holdsRun(run, context.chain))) {
			return null;
		}
		await ctx.db.patch("memory_backfills", run._id, { stepChain: undefined });
		if (run.state !== "running") {
			return null;
		}
		if (run.chain !== context.chain) {
			await queueStep(ctx, run, 0);
			return null;
		}
		if (result.kind !== "success") {
			await ctx.db.patch("memory_backfills", run._id, {
				lastError:
					result.kind === "failed"
						? result.error.slice(0, ERROR_CHARS)
						: "The step was canceled.",
				state: "stalled",
			});
			return null;
		}
		const waiting = await ctx.db
			.query("memory_backfill_users")
			.withIndex("by_backfillId_and_state", (q) =>
				q.eq("backfillId", run._id).eq("state", "waiting")
			)
			.first();
		if (waiting) {
			await queueStep(ctx, run, PACE_MS);
		} else {
			await ctx.db.patch("memory_backfills", run._id, {
				finishedAt: Date.now(),
				state: "done",
			});
		}
		return null;
	},
	returns: v.null(),
});
