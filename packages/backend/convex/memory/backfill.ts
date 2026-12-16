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

// =============================================================
// THE MEMORY BACKFILL (#1086, spec #1073).
//
// Gives the sessions people had before memory items what new sessions get:
// an episode with its keyword text, memory items through the extraction
// policy, and a memory profile built from them. An ops step, run by hand on
// one deployment at a time, never on deploy, and never by an agent against
// staging or prod; try it against a dev deployment:
//
// 1. `plan` finds the users (everyone with a session in the last 90 days, or
//    the users named, over their whole history if asked) and counts what
//    reading them would take and cost. Nothing is spent; `status` shows it.
// 2. `start` reads them, one user and up to `SESSIONS_PER_CALL` sessions a
//    step, one step at a time on the low-priority memory pool, `PACE_MS`
//    apart, so live work never waits behind it. `pause` and `resume` stop
//    and go on; a step that fails past its retries stalls the run until
//    `resume`, which goes on from where each user was left.
//
// Each step reads only what the live path would and has not: never a crisis
// or burned session, nothing with memory off or before it was turned back
// on, nothing marked read or waiting in the live queue (`awaitsExtraction`),
// nothing newer than the run's `until`. It goes through the live path's own
// extraction and episode ingest, so the do-not-record list, the read marks
// and every check against a forget or memory off since the read hold as they
// do for new sessions. Every call it makes is recorded as `backfill`. A long
// Talk's parts past the tenth (`MAX_TALK_PARTS`) go to the live extraction
// queue, still as its cost (`backfill` on the queue row). One run at a time.
//
// Runbook:
// - `bunx convex run memory/backfill:plan '{}'` plans everyone with a
//   session in the last 90 days; `'{"profileIds": [...], "fullHistory":
//   true}'` plans the users named, over their whole history.
// - Wait for `memory/backfill:status '{"backfillId": "..."}'` to show
//   `ready` with its `sessions`, `calls` and `estimate.dollars`, then
//   `memory/backfill:start`.
// - `memory/backfill:pause` and `:resume`; a `stalled` run shows its
//   `lastError` until `resume`, and `resume` with `'{"backfillId": "...",
//   "skipUser": true}'` leaves that user out.
// Admins do the same from admin/memoryBackfill.ts, audited, on the admin
// app's Memory backfill screen (`/memory/backfill`).
// =============================================================

const DAY = 24 * 60 * 60 * 1000;

/** How far back the backfill reads, unless asked for a full history. */
const BACKFILL_DAYS = 90;

/** Sessions newer than this are left to the live path, which may be reading them. */
const SETTLE_MS = 60 * 60 * 1000;

/** The wait between one step's end and the next one's start. */
const PACE_MS = 2000;

/** Sessions one find or count transaction reads. */
const SCAN_PAGE = 200;

/** Sessions one step looks through for up to `SESSIONS_PER_CALL` to read. */
const STEP_SCAN = 100;

/** A long Talk's parts one step reads; the live queue reads the rest. */
const MAX_TALK_PARTS = 10;

/** Users one plan may name; the admin app checks the same limit. */
export const MAX_NAMED_USERS = MEMORY_BACKFILL_MAX_NAMED_USERS;

/** A refusal the admin app can show: a code and words. */
const refusal = (code: string, message: string) =>
	new ConvexError({ code, message });

/** Characters of one session extraction reads at most (`MAX_SESSION_CHARS`). */
const SESSION_CHARS = 6000;

/** About four characters a token. */
const CHARS_PER_TOKEN = 4;

/** The estimate's guess at one extraction call beyond its sessions' words. */
const CALL_OVERHEAD = { input: 2500, output: 400 };

/** The estimate's guess at one memory profile build. */
const BUILD_CALL = { input: 3000, output: 800 };

/** The estimate's guess at the items one session keeps, each embedded. */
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

/** What `status` shows of a run. */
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
	/** Users left out by `resume` with `skipUser`, their steps failing. */
	usersSkipped: v.number(),
});

const NANOS_PER_DOLLAR = 1e9;

/** A run as `status` shows it. */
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

// ---------------------------------------------------------------
// Planning: find, count, estimate. Nothing is spent.
// ---------------------------------------------------------------

/**
 * Plan a backfill and start counting it. Everyone with a session in the last
 * `BACKFILL_DAYS` days, or the users named (`fullHistory`: all their
 * sessions). Returns the run's id; `status` shows its size and cost once its
 * state is `ready`, and nothing is read until `start`.
 */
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

/** The active scope: everyone with a session in the window, a page a call. */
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

/** A run's user's sessions in its window, after `after`, oldest first. */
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

/**
 * The estimate's guess at what reading a session takes: its words in tokens
 * and its parts. A Talk's rawInput is the person's lines, read a part of
 * `SESSION_CHARS` at a time; any other session is read once, cut to a part.
 */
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

/**
 * Count one user's sessions to read and what reading them would cost, a page
 * a call, then the next user; once all are counted the run is `ready`.
 */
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
		// A long Talk's parts past its first: a call each.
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
		// Counted: one extraction call per `SESSIONS_PER_CALL` and a build.
		const counted = !more && sessions > 0;
		let state: Doc<"memory_backfill_users">["state"] = "counting";
		if (!more) {
			state = counted ? "waiting" : "done";
		}
		await ctx.db.patch("memory_backfill_users", user._id, {
			// Read from the start of the window again once started.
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

/** The estimate with these calls, sessions and builds added. */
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
	// Each session's episode is embedded again, and the items it keeps.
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

/** A run's size, cost and progress. */
export const status = internalQuery({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		const run = await ctx.db.get("memory_backfills", backfillId);
		return run ? backfillStatus(run) : null;
	},
	returns: v.union(v.null(), backfillStatusValidator),
});

// ---------------------------------------------------------------
// Running: one step at a time on the memory pool.
// ---------------------------------------------------------------

/** Queue the run's next step, `runAfter` from now, under its chain. */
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

/** Whether another run is reading: two would read the same users twice over. */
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

/**
 * Go on with a run: from `ready` (start) or from `paused` or `stalled`
 * (resume), under a new chain so no step of an older one goes on.
 */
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
	// A step of an older chain still reading hands over when it is done
	// (`stepDone`), so two never read the same user at once.
	if (run.stepChain === undefined) {
		await queueStep(ctx, { _id: backfillId, chain }, 0);
	}
}

/**
 * Whether a step of `chain` holds the run: the one queued or reading. A run
 * from before the claim was kept goes by its chain alone.
 */
const holdsRun = (run: Doc<"memory_backfills">, chain: number) =>
	(run.stepChain ?? run.chain) === chain;

/** What `resume` takes. */
export const resumeArgs = {
	backfillId: v.id("memory_backfills"),
	/**
	 * Leave out the user a stalled run is stuck on (the first still waiting),
	 * whose step failed past its retries, and go on with the rest.
	 */
	skipUser: v.optional(v.boolean()),
};

/** Go on with a paused or stalled run, past its stuck user if asked. */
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

/** Stop a running run after the step in hand; `resume` goes on from there. */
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

/** Start reading a planned run. Check its `status` first: its size and cost. */
export const start = internalMutation({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		await startOrResume(ctx, backfillId, ["ready"]);
		return null;
	},
	returns: v.null(),
});

/** Stop a running run after the step in hand. */
export const pause = internalMutation({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		await pauseRun(ctx, backfillId);
		return null;
	},
	returns: v.null(),
});

/** Go on with a paused or stalled run from where each user was left. */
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

/**
 * What one step reads: the first user still waiting and up to
 * `SESSIONS_PER_CALL` of their sessions to read, looking through
 * `STEP_SCAN` from where they were left. Null once the run has stopped or
 * moved to another chain; `user: null` once nobody is waiting.
 */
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
		let after = user.after;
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
				// Nothing past this page: the user is done once it is read.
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
					/** Where the user was left when this step read them. */
					from: v.union(v.number(), v.null()),
					id: v.id("memory_backfill_users"),
					profileId: v.id("emotional_profiles"),
					sessionIds: v.array(v.id("sessions")),
				})
			),
		})
	),
});

/**
 * One step: the user's next sessions get their episode again (with the
 * keyword text an older ingest lacked) and are read for memory items, by
 * the live path's own code, every call recorded as `backfill`.
 */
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
			// A long Talk's next parts: read here up to a point, then queued
			// for the live path as it queues its own, so none is left unread.
			for (let part = 1; more.length > 0 && part < MAX_TALK_PARTS; part++) {
				try {
					more = await extractSessions(ctx, profileId, more, {
						backfill: true,
					});
				} catch (error) {
					// Marked read through their last part, these Talks are not
					// found again by a retry of this step: the queue reads on.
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

/** Record how far a step read its user. */
export const advance = internalMutation({
	args: {
		...chainArgs,
		after: v.optional(v.number()),
		done: v.boolean(),
		/** Where the user was left when the step read them; null, the start. */
		from: v.optional(v.union(v.number(), v.null())),
		read: v.number(),
		userId: v.id("memory_backfill_users"),
	},
	handler: async (ctx, args) => {
		const run = await ctx.db.get("memory_backfills", args.backfillId);
		const user = await ctx.db.get("memory_backfill_users", args.userId);
		if (
			!(run && user && user.state === "waiting" && holdsRun(run, args.chain)) ||
			// Progress from a stale read: someone moved the user on since.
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

/** Longest error a stalled run keeps. */
const ERROR_CHARS = 500;

/**
 * The pool's word on a step: queue the next, finish the run, or stall it on
 * a step that failed past its retries. A step of a paused or older chain
 * queues nothing.
 */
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
			// Resumed while this step read: the new chain goes on from here.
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
