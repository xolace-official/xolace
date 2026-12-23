// @vitest-environment edge-runtime

import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { MockEmbeddingModelV3 } from "ai/test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import manifest from "../../scripts/kindling/dev/manifest.json";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { ERROR_CODES } from "../lib/shared";
import {
	scheduled,
	scheduledCalls,
	seedMetadata,
	seedSession,
} from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import {
	aggregatesMock,
	anthropicMock,
	noopJob,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "./mocks.helpers";
import { must } from "./must.helpers";

type ManifestTrack = Omit<
	Doc<"audio_tracks">,
	"_id" | "_creationTime" | "key" | "thumbKey" | "active"
> & {
	audioPath: string;
	thumbPath: string;
};

const WHY =
	"You said the mornings are the hardest, so this is one slow minute before the day starts.";
const twig = (actionType: string, order: number, why = WHY) => ({
	actionType,
	order,
	why,
});
const goodReply = JSON.stringify([
	twig("breathing", 1),
	twig("xolacer", 2),
	twig("bridge", 3),
]);

const stub = vi.hoisted(() => ({
	embedFails: false,
	entitlementThrows: false,
	events: [] as { event: string; properties: Record<string, unknown> }[],
	eventsDown: false,
	isPlus: true,
	libraryHits: [] as { key: string; scores: number[] }[],
	limit: { ok: true } as { ok: boolean; retryAfter?: number },
	reply: "" as string,
	requests: [] as { messages: { content: unknown }[] }[],
	searched: [] as string[],
	searchFails: false,
	trackHits: {} as Record<string, { key: string; scores: number[] }[]>,
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => ({
	posthog: {
		capture: (
			_ctx: unknown,
			e: { event: string; properties: Record<string, unknown> }
		) => {
			if (stub.eventsDown) {
				return Promise.reject(new Error("posthog down"));
			}
			stub.events.push(e);
			return Promise.resolve();
		},
	},
}));
vi.mock("../rag", () => {
	const base = ragMock();
	return {
		...base,
		rag: {
			...base.rag,
			getNamespace: async (_ctx: unknown, args: { namespace: string }) => ({
				namespaceId: args.namespace,
			}),
			options: {
				...base.rag.options,
				textEmbeddingModel: new MockEmbeddingModelV3({
					doEmbed: ({ values }) => {
						if (stub.embedFails) {
							return Promise.reject(new Error("embeddings down"));
						}
						return Promise.resolve({
							embeddings: values.map(() => [0]),
							warnings: [],
						});
					},
				}),
			},
			search: (_ctx: unknown, args: { namespace: string }) => {
				stub.searched.push(args.namespace);
				if (stub.searchFails) {
					return Promise.reject(new Error("vector search down"));
				}
				const hits =
					args.namespace === "library"
						? stub.libraryHits
						: (stub.trackHits[args.namespace] ?? []);
				return Promise.resolve({
					entries: hits.map((h) => ({
						entryId: `e_${h.key}`,
						key: h.key,
						text: "",
					})),
					results: hits.flatMap((h) =>
						h.scores.map((score) => ({ entryId: `e_${h.key}`, score }))
					),
				});
			},
		},
	};
});
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: { getUrl: async (key: string) => `https://r2.test/${key}` },
}));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => stub.limit),
}));
vi.mock("../ai/providers/anthropic", async (orig) => {
	const mock = anthropicMock(() => stub.reply);
	return {
		...(await orig<typeof import("../ai/providers/anthropic")>()),
		getAnthropicClient: () => ({
			messages: {
				create: (req: { messages: { content: unknown }[] }) => {
					stub.requests.push(req);
					return mock.getAnthropicClient().messages.create();
				},
			},
		}),
	};
});
vi.mock("../revenuecat", () =>
	revenuecatMock(() => {
		if (stub.entitlementThrows) {
			throw new Error("RC down");
		}
		return stub.isPlus;
	})
);
vi.mock("../jobs/profileStats", () => ({ updateAfterSession: noopJob() }));
vi.mock("../streamSetup", async (orig) => ({
	...(await orig<typeof import("../streamSetup")>()),
	addToXolaceChannel: noopJob(),
}));
vi.mock("../ai/reflectionAgent/trigger", () => ({
	onSessionComplete: noopJob(),
}));
vi.mock("../followUps", async (orig) => ({
	...(await orig<typeof import("../followUps")>()),
	purgeForProfile: noopJob(),
	startFollowUpWorkflow: noopJob(),
}));
interface Sent {
	notification: { title?: string; body?: string; data?: unknown };
}
const sentPushes = vi.hoisted(() => [] as Sent[]);
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: (_ctx: unknown, args: Sent) => {
		sentPushes.push(args);
		return Promise.resolve();
	},
}));

beforeEach(() => {
	stub.isPlus = true;
	stub.entitlementThrows = false;
	stub.eventsDown = false;
	stub.reply = goodReply;
	stub.limit = { ok: true };
	stub.requests = [];
	stub.libraryHits = [];
	stub.embedFails = false;
	stub.searchFails = false;
	stub.searched = [];
	stub.trackHits = {};
	stub.events = [];
	sentPushes.length = 0;
});
afterEach(() => vi.restoreAllMocks());

type SupportNeed = NonNullable<Doc<"emotional_metadata">["supportNeed"]>;

async function seedQualifying(
	user: SeededUser,
	supportNeed: SupportNeed = "light"
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "confirmed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		suggestedSpecialty: "burnout",
		supportNeed,
	});
	return sessionId;
}

async function setNotifications(user: SeededUser, enabled: boolean) {
	await user.root.run(async (ctx) => {
		const prefs = must(
			await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique(),
			"preferences"
		);
		await ctx.db.patch("preferences", prefs._id, {
			notifications: { ...prefs.notifications, enabled },
		});
	});
}

async function asNotifiableUser() {
	const user = await asNewUser();
	workpoolTest.register(user.root, "outreachPush");
	await setNotifications(user, true);
	return user;
}

const generate = (user: SeededUser, sessionId: Id<"sessions">) =>
	user.root.action(internal.ai.paths.generate.run, {
		emotionalProfileId: user.profileId,
		sessionId,
	});

const readPaths = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("paths")
			.withIndex("by_profile_and_status", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

async function seedCatalogue(user: SeededUser) {
	await user.root.run(async (ctx) => {
		for (const { audioPath, thumbPath, ...t } of manifest as ManifestTrack[]) {
			await ctx.db.insert("audio_tracks", {
				...t,
				active: true,
				key: audioPath,
				thumbKey: thumbPath,
			} as Doc<"audio_tracks">);
		}
	});
}

const readSteps = (user: SeededUser, pathId: Id<"paths">) =>
	user.root.run((ctx) =>
		ctx.db
			.query("path_steps")
			.withIndex("by_path", (q) => q.eq("pathId", pathId))
			.collect()
	);

describe("ai/paths/generate.run", () => {
	it("writes one active kindling with 3–4 pending twigs for a Plus user", async () => {
		const user = await asNewUser();
		const sessionId = await seedQualifying(user, "light");

		await generate(user, sessionId);

		const [path, ...rest] = await readPaths(user);
		expect(rest).toEqual([]);
		expect(path).toMatchObject({ sessionId, status: "active" });
		const steps = await readSteps(user, path._id);
		expect(steps.length).toBeGreaterThanOrEqual(3);
		expect(steps.length).toBeLessThanOrEqual(4);
		expect(steps.every((s) => s.state === "pending")).toBe(true);
		expect(steps.map((s) => s.actionType).sort()).toEqual([
			"breathing",
			"bridge",
			"xolacer",
		]);
		expect(steps.find((s) => s.actionType === "xolacer")?.params).toEqual({
			specialty: "burnout",
		});
	});

	it("writes no paths row when fewer than 2 twigs survive", async () => {
		stub.reply = JSON.stringify([
			twig("breathing", 1),
			twig("not_a_key", 2),
			twig("not_a_key_either", 3),
		]);
		const user = await asNewUser();
		const sessionId = await seedQualifying(user);
		const error = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);

		await generate(user, sessionId);

		expect(await readPaths(user)).toEqual([]);
		expect(error).toHaveBeenCalledWith(
			"kindling: no-ship",
			expect.objectContaining({ reason: "fewer_than_min_twigs", surviving: 1 })
		);
	});

	it("ships a kindling with 2 surviving twigs", async () => {
		stub.reply = JSON.stringify([
			twig("breathing", 1),
			twig("xolacer", 2),
			twig("not_a_key", 3),
		]);
		const user = await asNewUser();
		const sessionId = await seedQualifying(user);
		vi.spyOn(console, "error").mockImplementation(() => undefined);

		await generate(user, sessionId);

		const [path] = await readPaths(user);
		expect(path).toMatchObject({ sessionId, status: "active" });
		expect(
			(await readSteps(user, path._id)).map((s) => s.actionType).sort()
		).toEqual(["breathing", "xolacer"]);
	});

	it("writes nothing for a free user", async () => {
		stub.isPlus = false;
		const user = await asNewUser();
		const sessionId = await seedQualifying(user, "active");
		const error = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);

		await generate(user, sessionId);

		expect(await readPaths(user)).toEqual([]);
		expect(error).not.toHaveBeenCalled();
	});

	it("offers try-this on an unflagged session, never on one safeguard flagged (#567)", async () => {
		stub.reply = JSON.stringify([
			twig("try_brisk_walk", 1),
			twig("breathing", 2),
			twig("bridge", 3),
			twig("xolacer", 4),
		]);
		const user = await asNewUser();
		await generate(user, await seedQualifying(user));
		expect(String(stub.requests[0].messages[0].content)).toContain(
			"- try_brisk_walk:"
		);

		const flagged = await seedSession(user.root, user.profileId, {
			state: "confirmed",
		});
		await seedMetadata(user.root, flagged, user.profileId, {
			safeguardLevel: "gentle",
			suggestedSpecialty: "burnout",
			supportNeed: "light",
		});
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		await generate(user, flagged);
		expect(String(stub.requests[1].messages[0].content)).not.toContain("try_");
		const path = must(
			(await readPaths(user)).find((p) => p.sessionId === flagged),
			"the flagged session's path"
		);
		const types = (await readSteps(user, path._id)).map((s) => s.actionType);
		expect(types.sort()).toEqual(["breathing", "bridge", "xolacer"]);
	});

	it("flips the previous active kindling to replaced, keeping its row", async () => {
		const user = await asNewUser();
		const first = await seedQualifying(user);
		await generate(user, first);
		const second = await seedQualifying(user);

		await generate(user, second);

		const paths = await readPaths(user);
		expect(paths.map((p) => [p.sessionId, p.status])).toEqual(
			expect.arrayContaining([
				[first, "replaced"],
				[second, "active"],
			])
		);
		expect(paths.filter((p) => p.status === "active")).toHaveLength(1);
	});
});

const readNotifications = async (user: SeededUser) => {
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	return await user.root.run((ctx) =>
		ctx.db.query("notification_log").take(10)
	);
};

const readOutreach = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("outreach")
			.withIndex("by_profile_created", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.take(10)
	);

describe("the kindling_ready notification (#335)", () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: Date.now() });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("fires only after the kindling is written, deep-linking via type alone", async () => {
		const user = await asNotifiableUser();
		await generate(user, await seedQualifying(user));

		const [log] = await readNotifications(user);
		expect(log).toMatchObject({ delivered: true, type: "kindling_ready" });
		expect(sentPushes).toHaveLength(1);
		expect(sentPushes[0].notification.data).toMatchObject({
			type: "kindling_ready",
		});
	});

	it("sends nothing when the user has notifications disabled", async () => {
		const user = await asNotifiableUser();
		const sessionId = await seedQualifying(user);
		await setNotifications(user, false);

		await generate(user, sessionId);

		expect(await readNotifications(user)).toEqual([]);
		expect(sentPushes).toEqual([]);
		expect(await readOutreach(user)).toMatchObject([
			{ outcome: "suppressed", suppressedReason: "no_channel" },
		]);
	});

	it("suppresses for a user dormant 30+ days, recorded on the outreach", async () => {
		const user = await asNotifiableUser();
		const sessionId = await seedQualifying(user);
		await user.root.run(async (ctx) => {
			await ctx.db.patch("emotional_profiles", user.profileId, {
				lastSessionAt: Date.now() - 31 * 24 * 60 * 60 * 1000,
			});
		});

		await generate(user, sessionId);

		expect(await readNotifications(user)).toEqual([]);
		expect(await readOutreach(user)).toMatchObject([
			{
				intent: "kindling_ready",
				outcome: "suppressed",
				suppressedReason: "user_inactive",
			},
		]);
		expect(sentPushes).toEqual([]);
	});

	it("suppresses while an escalation-derived follow-up is active", async () => {
		const user = await asNotifiableUser();
		const sessionId = await seedQualifying(user);
		await user.root.run(async (ctx) => {
			await ctx.db.insert("follow_up_cards", {
				cardText: "still here",
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				escalationDerived: true,
				sessionId,
				status: "ready",
				tier: "acute",
				workflowId: "wf1" as WorkflowId,
			});
		});

		await generate(user, sessionId);

		expect(await readNotifications(user)).toEqual([]);
		expect(await readOutreach(user)).toMatchObject([
			{
				intent: "kindling_ready",
				outcome: "suppressed",
				suppressedReason: "escalation_active",
			},
		]);
		expect(sentPushes).toEqual([]);
	});

	it("suppresses while a superseded escalation-derived follow-up is unresolved", async () => {
		const user = await asNotifiableUser();
		const sessionId = await seedQualifying(user);
		await user.root.run(async (ctx) => {
			await ctx.db.insert("follow_up_cards", {
				cardText: "still here",
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				escalationDerived: true,
				sessionId,
				status: "superseded",
				tier: "acute",
				workflowId: "wf1" as WorkflowId,
			});
		});

		await generate(user, sessionId);

		expect(await readNotifications(user)).toEqual([]);
		expect(await readOutreach(user)).toMatchObject([
			{
				intent: "kindling_ready",
				outcome: "suppressed",
				suppressedReason: "escalation_active",
			},
		]);
		expect(sentPushes).toEqual([]);
	});

	it("is not starved by the shared notification bucket already being spent today", async () => {
		const user = await asNotifiableUser();
		const sessionId = await seedQualifying(user);
		await user.root.mutation(internal.notifications.schedule, {
			content: "30 days",
			emotionalProfileId: user.profileId,
			scheduledFor: Date.now(),
			triggerReason: "test",
			type: "milestone",
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		sentPushes.length = 0;

		await generate(user, sessionId);

		const logs = await readNotifications(user);
		const kindlingLog = logs.find((l) => l.type === "kindling_ready");
		expect(kindlingLog).toMatchObject({ delivered: true });
		expect(sentPushes).toHaveLength(1);
	});

	it("does not suppress for a resolved (non-active) follow-up card", async () => {
		const user = await asNotifiableUser();
		const sessionId = await seedQualifying(user);
		await user.root.run(async (ctx) => {
			await ctx.db.insert("follow_up_cards", {
				cardText: "still here",
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				escalationDerived: true,
				resolvedAt: Date.now(),
				sessionId,
				status: "resolved",
				tier: "acute",
				workflowId: "wf2" as WorkflowId,
			});
		});

		await generate(user, sessionId);

		const [log] = await readNotifications(user);
		expect(log).toMatchObject({ delivered: true, type: "kindling_ready" });
	});
});

describe("the completion hook", () => {
	it("fires from completeSession", async () => {
		const user = await asNewUser();
		const sessionId = await seedQualifying(user);

		await user.t.mutation(api.sessions.completeSession, { sessionId });

		const call = scheduled(
			await scheduledCalls(user.root),
			"ai/paths/generate:run"
		);
		expect(call?.args).toEqual({
			emotionalProfileId: user.profileId,
			sessionId,
			settingUpAt: expect.any(Number),
		});
	});
});

describe("requestKindling (free → Plus at session-end)", () => {
	const activate = (user: SeededUser) =>
		user.root.mutation(internal.premium.onEntitlementActivated, {
			appUserId: user.profileId,
			entitlementId: "xolace-plus",
			isSandbox: true,
			sourceEventType: "INITIAL_PURCHASE",
		});

	it("parks the session while free, re-queues once the webhook lands, and only once", async () => {
		const user = await asNewUser();
		const sessionId = await seedQualifying(user);
		stub.isPlus = false;

		await user.t.mutation(api.paths.requestKindling, { sessionId });
		expect(
			scheduled(await scheduledCalls(user.root), "ai/paths/generate:run")
		).toBeUndefined();

		stub.isPlus = true;
		await activate(user);
		await activate(user);
		const runs = (await scheduledCalls(user.root)).filter((c) =>
			c.name.endsWith("ai/paths/generate:run")
		);
		expect(runs.map((c) => c.args)).toEqual([
			{
				bought: true,
				emotionalProfileId: user.profileId,
				sessionId,
				settingUpAt: expect.any(Number),
			},
		]);
	});

	it("schedules immediately when Plus is already visible server-side", async () => {
		const user = await asNewUser();
		const sessionId = await seedQualifying(user);

		await user.t.mutation(api.paths.requestKindling, { sessionId });
		const call = scheduled(
			await scheduledCalls(user.root),
			"ai/paths/generate:run"
		);
		expect(call?.args).toEqual({
			bought: true,
			emotionalProfileId: user.profileId,
			sessionId,
			settingUpAt: expect.any(Number),
		});
	});
});

describe("cascade", () => {
	it("dataWipe deletes path_steps by path, then the paths row", async () => {
		const user = await asNewUser();
		const sessionId = await seedQualifying(user);
		await generate(user, sessionId);
		const [path] = await readPaths(user);
		expect(await readSteps(user, path._id)).not.toEqual([]);

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});

		expect(await readPaths(user)).toEqual([]);
		expect(await readSteps(user, path._id)).toEqual([]);
	});
});

describe("the active-kindling screen API (#333)", () => {
	async function withKindling() {
		const user = await asNewUser();
		const sessionId = await seedQualifying(user);
		await generate(user, sessionId);
		const active = await user.t.query(api.paths.getActive, {});
		if (!active) {
			throw new Error("expected an active kindling");
		}
		return { active, sessionId, user };
	}

	it("getActive returns the twigs in suggested order, and null when there is none", async () => {
		const user = await asNewUser();
		expect(await user.t.query(api.paths.getActive, {})).toBeNull();

		const sessionId = await seedQualifying(user);
		await generate(user, sessionId);

		const active = await user.t.query(api.paths.getActive, {});
		expect(active?.sessionId).toBe(sessionId);
		expect(active?.twigs.map((t) => [t.order, t.kind, t.state])).toEqual([
			[1, "breathing", "pending"],
			[2, "xolacer", "pending"],
			[3, "bridge", "pending"],
		]);
	});

	it("a try-this twig reaches only clients that ask for it, and both controls settle it (#567)", async () => {
		stub.reply = JSON.stringify([
			twig("try_brisk_walk", 1),
			twig("breathing", 2),
			twig("bridge", 3),
		]);
		const user = await asNewUser();
		await generate(user, await seedQualifying(user));

		const old = await user.t.query(api.paths.getActive, { withRead: true });
		expect(old?.twigs.map((t) => t.kind)).toEqual(["breathing", "bridge"]);

		const active = await user.t.query(api.paths.getActive, {
			withRead: true,
			withTry: true,
		});
		const [tryThis] = must(active, "the active path").twigs;
		expect(tryThis).toMatchObject({
			detail: "Go for a 15–20 minute brisk walk today.",
			kind: "try",
			title: "A brisk walk",
		});
		await user.t.mutation(api.paths.completeStep, { stepId: tryThis._id });
		expect(
			(await user.t.query(api.paths.getActive, { withTry: true }))?.twigs[0]
				.state
		).toBe("done");

		await generate(user, await seedQualifying(user));
		const next = await user.t.query(api.paths.getActive, { withTry: true });
		await user.t.mutation(api.paths.skipStep, {
			stepId: must(next, "the next path").twigs[0]._id,
		});
		expect(
			(await user.t.query(api.paths.getActive, { withTry: true }))?.twigs[0]
		).toMatchObject({
			kind: "try",
			state: "skipped",
		});
	});

	it("skipStep and completeStep are independent of order and close the kindling once nothing is pending", async () => {
		const { user, active } = await withKindling();
		const [breathing, xolacer, bridge] = active.twigs;

		await user.t.mutation(api.paths.skipStep, { stepId: xolacer._id });
		let now = await user.t.query(api.paths.getActive, {});
		expect(now?.twigs.map((t) => t.state)).toEqual([
			"pending",
			"skipped",
			"pending",
		]);

		await user.t.mutation(api.paths.completeStep, { stepId: bridge._id });
		await user.t.mutation(api.paths.completeStep, { stepId: breathing._id });
		now = await user.t.query(api.paths.getActive, {});
		expect(now).toBeNull();
		const [path] = await readPaths(user);
		expect(path.status).toBe("completed");
	});

	it("getLatest reports a dismissed kindling, and is null for a free user or with none", async () => {
		const fresh = await asNewUser();
		expect(await fresh.t.query(api.paths.getLatest, {})).toBeNull();

		const { user, active } = await withKindling();
		await user.t.mutation(api.paths.dismiss, { pathId: active._id });
		expect((await user.t.query(api.paths.getLatest, {}))?.status).toBe(
			"dismissed"
		);
		stub.isPlus = false;
		expect(await user.t.query(api.paths.getLatest, {})).toBeNull();
	});

	it("a kindling outlives Plus only for a client that asks with withFree (#1333)", async () => {
		const { user, active } = await withKindling();
		stub.isPlus = false;

		expect(
			await user.t.query(api.paths.getActive, { withRead: true, withTry: true })
		).toBeNull();
		expect(await user.t.query(api.paths.getActive, { withFree: true })).toEqual(
			active
		);
	});

	it("without Plus, the twigs can still be tended and skipped, and the kindling closes (#1333)", async () => {
		const { user, active } = await withKindling();
		stub.isPlus = false;
		const [breathing, xolacer, bridge] = active.twigs;

		await user.t.mutation(api.paths.skipStep, { stepId: xolacer._id });
		await user.t.mutation(api.paths.completeStep, { stepId: breathing._id });
		await user.t.mutation(api.paths.completeStep, { stepId: bridge._id });

		expect(
			await user.t.query(api.paths.getActive, { withFree: true })
		).toBeNull();
		expect(await user.t.query(api.paths.getLatest, {})).toBeNull();
		expect(
			await user.t.query(api.paths.getLatest, { withFree: true })
		).toMatchObject({ _id: active._id, status: "completed" });
	});

	it("another user cannot touch my twigs", async () => {
		const { user, active } = await withKindling();
		const other = await asNewUser(2, user.root);

		await expect(
			other.t.mutation(api.paths.skipStep, { stepId: active.twigs[0]._id })
		).rejects.toThrow();
		await expect(
			other.t.mutation(api.paths.dismiss, { pathId: active._id })
		).rejects.toThrow();
	});
});

describe("kindling events say the plan the user is on (#1334)", () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: Date.now() });
		vi.spyOn(console, "error").mockImplementation(() => undefined);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	/** The kindling events sent since the last call, without outreach's own. */
	const sent = () => {
		const events = stub.events.filter(
			(e) => e.event.startsWith("path_") || e.event.startsWith("step_")
		);
		stub.events = [];
		return events.map((e) => [e.event, e.properties]);
	};

	async function make(user: SeededUser) {
		const sessionId = await seedQualifying(user);
		await generate(user, sessionId);
		const active = must(
			await user.t.query(api.paths.getActive, { withFree: true }),
			"an active kindling"
		);
		return { pathId: active._id, sessionId, twigs: active.twigs };
	}

	it("on every event, read as it is sent, beside all it already carried", async () => {
		stub.reply = JSON.stringify([
			twig("breathing", 1),
			twig("bridge", 2),
			twig("not_a_key", 3),
		]);
		const user = await asNotifiableUser();
		const first = await make(user);
		const generated = {
			actionTypes: ["breathing", "bridge"],
			historyKinds: [],
			modelVersion: expect.any(String),
			readFallback: expect.any(Boolean),
			readSearch: "skipped",
			tier: "plus",
			trackSearch: [],
			twigs: 2,
			withheld: [],
		};
		const dropped = {
			actionType: null,
			reason: "unknown_action_type",
			tier: "plus",
		};
		expect(sent()).toEqual([
			["path_twig_dropped", { ...dropped, sessionId: first.sessionId }],
			[
				"path_generated",
				{ ...generated, pathId: first.pathId, sessionId: first.sessionId },
			],
			["path_notified", { pathId: first.pathId, tier: "plus" }],
		]);

		// Made on Plus, tended after it ended: the event says free.
		stub.isPlus = false;
		const [breathing, bridge] = first.twigs;
		await user.t.mutation(api.paths.completeStep, {
			by: "track",
			stepId: breathing._id,
		});
		await user.t.mutation(api.paths.skipStep, { stepId: bridge._id });
		expect(sent()).toEqual([
			[
				"step_completed",
				{
					actionType: "breathing",
					by: "track",
					order: 1,
					pathId: first.pathId,
					tier: "free",
				},
			],
			[
				"step_skipped",
				{
					actionType: "bridge",
					order: 2,
					pathId: first.pathId,
					tier: "free",
				},
			],
			["path_completed", { pathId: first.pathId, tier: "free", twigs: 2 }],
		]);

		stub.isPlus = true;
		const second = await make(user);
		sent();
		const third = await make(user);
		expect(sent()).toContainEqual([
			"path_replaced",
			{
				pathId: second.pathId,
				replacedBySessionId: third.sessionId,
				tier: "plus",
			},
		]);

		stub.isPlus = false;
		await user.t.mutation(api.paths.dismiss, { pathId: third.pathId });
		expect(sent()).toEqual([
			["path_dismissed", { pathId: third.pathId, tier: "free" }],
		]);

		stub.isPlus = true;
		stub.limit = { ok: false };
		const refused = await seedQualifying(user);
		await generate(user, refused);
		expect(sent()).toEqual([
			[
				"path_no_ship",
				{
					reason: "rate_limited",
					sessionId: refused,
					surviving: 0,
					tier: "plus",
				},
			],
		]);
	});

	it("goes without a plan it can't read, and a failed capture leaves the twig tended", async () => {
		const user = await asNotifiableUser();
		const { pathId, twigs } = await make(user);
		sent();

		stub.entitlementThrows = true;
		await user.t.mutation(api.paths.skipStep, { stepId: twigs[0]._id });
		expect(sent()).toEqual([
			["step_skipped", { actionType: "breathing", order: 1, pathId }],
		]);

		stub.eventsDown = true;
		await user.t.mutation(api.paths.completeStep, { stepId: twigs[1]._id });
		expect((await readSteps(user, pathId)).map((s) => s.state)).toEqual([
			"skipped",
			"done",
			"pending",
		]);
	});

	it("drops a key the event doesn't list, and sends nothing that says crisis", async () => {
		const user = await asNotifiableUser();
		const { pathId } = await make(user);
		sent();

		const { captureKindling } = await import("../paths/analytics");
		const sneaked = { pathId, tier: "free", why: WHY };
		await user.root.run((ctx) =>
			captureKindling(ctx, "path_dismissed", user.profileId, sneaked)
		);
		expect(sent()).toEqual([["path_dismissed", { pathId, tier: "plus" }]]);

		const said = { actionType: "crisis", order: 1, pathId };
		await user.root.run((ctx) =>
			captureKindling(ctx, "step_skipped", user.profileId, said)
		);
		expect(sent()).toEqual([]);
	});

	it("never sends a twig type the model made up, only that it did", async () => {
		// No tracks are seeded, so the anxiety twig is ours but wasn't offered.
		stub.reply = JSON.stringify([
			twig("breathing", 1),
			twig("bridge", 2),
			twig("call_your_sister_ama", 3),
			twig("audio_topic_anxiety_relief", 4),
		]);
		const user = await asNotifiableUser();
		await make(user);

		const events = sent();
		expect(JSON.stringify(events)).not.toContain("call_your_sister_ama");
		expect(
			events.filter(([event]) => event === "path_twig_dropped")
		).toMatchObject([
			[
				"path_twig_dropped",
				{ actionType: null, reason: "unknown_action_type" },
			],
			[
				"path_twig_dropped",
				{
					actionType: "audio_topic_anxiety_relief",
					reason: "unknown_action_type",
				},
			],
		]);
	});
});

describe("stale kindling screens", () => {
	it("refuses twig writes once the kindling is dismissed", async () => {
		const user = await asNewUser();
		await generate(user, await seedQualifying(user));
		const active = await user.t.query(api.paths.getActive, {});
		if (!active) {
			throw new Error("expected an active kindling");
		}
		await user.t.mutation(api.paths.dismiss, { pathId: active._id });

		await expect(
			user.t.mutation(api.paths.skipStep, { stepId: active.twigs[0]._id })
		).rejects.toThrow();
	});
});

describe("paths.getBoundAudioTrack (#334)", () => {
	const licence = {
		acquiredAt: 0,
		artist: "Artist",
		attributionRequired: true,
		attributionText: "Music by Artist — Pixabay",
		licenceName: "Pixabay",
		licenceUrl: "https://pixabay.com/service/license-summary/",
		source: "Pixabay",
		sourceUrl: "https://pixabay.com",
	};
	const row = (
		extra: Partial<Doc<"audio_tracks">>
	): Omit<Doc<"audio_tracks">, "_id" | "_creationTime"> => ({
		active: true,
		durationSec: 300,
		family: "support",
		key: "audio/s.m4a",
		sha256: "s",
		slug: "s",
		sourceTags: [],
		tags: [],
		thumbKey: "thumb/s.webp",
		thumbSha256: "s",
		title: "Track",
		topic: "audio_topic_anxiety",
		...extra,
	});
	const seedRow = (user: SeededUser, extra: Partial<Doc<"audio_tracks">>) =>
		user.root.run((ctx) =>
			ctx.db.insert("audio_tracks", row(extra) as Doc<"audio_tracks">)
		);

	it("carries verbatim attributionText only when the licence requires it", async () => {
		const user = await asNewUser();
		await seedRow(user, {
			family: "music",
			licence,
			slug: "m1",
			topic: "music_topic_calm",
		});
		await seedRow(user, {
			family: "music",
			licence: { ...licence, attributionRequired: false },
			slug: "m2",
			topic: "music_topic_calm",
		});

		expect(
			(await user.t.query(api.paths.getBoundAudioTrack, { slug: "m1" }))
				?.attributionText
		).toBe("Music by Artist — Pixabay");
		expect(
			(await user.t.query(api.paths.getBoundAudioTrack, { slug: "m2" }))
				?.attributionText
		).toBeUndefined();
	});

	it("derives showCrisisLine from tier 4 server-side", async () => {
		const user = await asNewUser();
		await seedRow(user, { safetyReviewedAt: 1, slug: "t4", tier: 4 });
		await seedRow(user, { safetyReviewedAt: 1, slug: "t3", tier: 3 });

		expect(
			(await user.t.query(api.paths.getBoundAudioTrack, { slug: "t4" }))
				?.showCrisisLine
		).toBe(true);
		expect(
			(await user.t.query(api.paths.getBoundAudioTrack, { slug: "t3" }))
				?.showCrisisLine
		).toBe(false);
	});

	describe("a kindling unlocks its own tracks (ADR 0021)", () => {
		async function withTracks(user: SeededUser, slugs: string[]) {
			const sessionId = await seedQualifying(user);
			return await user.root.run(async (ctx) => {
				const pathId = await ctx.db.insert("paths", {
					emotionalProfileId: user.profileId,
					generatedAt: 1,
					model: "m",
					modelVersion: "v",
					sessionId,
					status: "active",
				});
				const stepIds: Id<"path_steps">[] = [];
				for (const [i, slug] of slugs.entries()) {
					stepIds.push(
						await ctx.db.insert("path_steps", {
							actionType: slug.startsWith("read")
								? "read"
								: `${slug.startsWith("m") ? "music" : "audio"}_topic_calm`,
							order: i + 1,
							params: { slug },
							pathId,
							state: "pending",
							why: WHY,
						})
					);
				}
				return { pathId, stepIds };
			});
		}
		const play = (user: SeededUser, slug: string) =>
			user.t.query(api.paths.getBoundAudioTrack, { slug });

		it("plays an audio or music twig's track without Plus, and no other", async () => {
			const user = await asNewUser();
			for (const slug of ["voice", "m1", "other", "read-1"]) {
				await seedRow(user, { key: `audio/${slug}`, slug });
			}
			await withTracks(user, ["voice", "m1", "read-1"]);
			stub.isPlus = false;

			expect((await play(user, "voice"))?.url).toBe(
				"https://r2.test/audio/voice"
			);
			expect((await play(user, "m1"))?.url).toBe("https://r2.test/audio/m1");
			await expect(play(user, "other")).rejects.toThrow("Xolace+");
			// A read twig names a Lantern entry, never the track that shares its slug.
			await expect(play(user, "read-1")).rejects.toThrow("Xolace+");
		});

		it("refuses a track that is only in someone else's kindling", async () => {
			const user = await asNewUser();
			const other = await asNewUser(2, user.root);
			await seedRow(user, { slug: "voice" });
			await withTracks(user, ["voice"]);
			await withTracks(other, ["m1"]);
			stub.isPlus = false;

			await expect(play(other, "voice")).rejects.toThrow("Xolace+");
		});

		it.each(["replaced", "dismissed", "completed"] as const)(
			"ends when the kindling is %s",
			async (end) => {
				const user = await asNewUser();
				await seedRow(user, { slug: "voice" });
				const { pathId, stepIds } = await withTracks(user, ["voice"]);
				stub.isPlus = false;
				expect(await play(user, "voice")).not.toBeNull();

				if (end === "dismissed") {
					await user.t.mutation(api.paths.dismiss, { pathId });
				} else if (end === "completed") {
					await user.t.mutation(api.paths.completeStep, {
						by: "track",
						stepId: stepIds[0],
					});
				} else {
					stub.isPlus = true;
					await generate(user, await seedQualifying(user));
					stub.isPlus = false;
				}
				const ended = await user.root.run((ctx) => ctx.db.get("paths", pathId));
				expect(ended?.status).toBe(end);

				await expect(play(user, "voice")).rejects.toThrow("Xolace+");
			}
		);

		it("codes the refusal only when asked, so other callers still retry it", async () => {
			const user = await asNewUser();
			await seedRow(user, { slug: "voice" });
			stub.isPlus = false;
			const refusal = (withRefusal?: boolean) =>
				user.t
					.query(api.paths.getBoundAudioTrack, { slug: "voice", withRefusal })
					.catch((e: unknown) => e);

			expect(await refusal()).not.toBeInstanceOf(ConvexError);
			expect(await refusal(true)).toMatchObject({
				data: { code: ERROR_CODES.plusRequired },
			});
		});
	});
});

describe("compounding context for Kindling (#521)", () => {
	const DAY = 86_400_000;

	async function seedReading(
		user: SeededUser,
		daysAgo: number,
		tags: string[],
		intensity: number
	) {
		const sessionId = await seedSession(user.root, user.profileId, {
			confirmationState: "confirmed",
			createdAt: Date.now() - daysAgo * DAY,
			state: "completed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, {
			intensity,
			thematicTags: tags,
		});
	}

	async function compoundingWork(user: SeededUser) {
		for (let i = 0; i < 50; i++) {
			await seedReading(user, 120 - i * 2, ["work"], 4);
		}
		for (let d = 1; d <= 7; d++) {
			await seedReading(user, d + 0.5, ["work"], 10);
		}
		await user.root.run((ctx) =>
			ctx.db.insert("compounding_stretches", {
				anchorBaseline: 67,
				domain: "work",
				emotionalProfileId: user.profileId,
				startedAt: Date.now() - 20 * DAY,
			})
		);
	}

	async function tonight(
		user: SeededUser,
		tags: string[],
		over: {
			kept?: boolean;
			safeguardLevel?: Doc<"emotional_metadata">["safeguardLevel"];
		} = {}
	) {
		const sessionId = await seedSession(user.root, user.profileId, {
			kept: over.kept ?? true,
			state: "confirmed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, {
			supportNeed: "light",
			thematicTags: tags,
			...(over.safeguardLevel ? { safeguardLevel: over.safeguardLevel } : {}),
		});
		const before = stub.requests.length;
		await generate(user, sessionId);
		if (stub.requests.length === before) {
			return null;
		}
		return String(
			must(stub.requests.at(-1), "a model request").messages[0].content
		);
	}

	it.each([
		["elevated", { safeguardLevel: "elevated" as const }],
		["crisis", { safeguardLevel: "crisis" as const }],
		["burned", { kept: false }],
	])("carries no compounding context on a %s session", async (_, over) => {
		const user = await asNewUser();
		await compoundingWork(user);
		const prompt = await tonight(user, ["burnout"], over);
		expect(prompt).toContain("## This session");
		expect(prompt).not.toContain("weighing on them");
	});

	it("makes no call at all for a free user", async () => {
		stub.isPlus = false;
		const user = await asNewUser();
		await compoundingWork(user);
		expect(await tonight(user, ["burnout"])).toBeNull();
	});
});

describe("past outcomes shape the pick (#565)", () => {
	const DAY = 86_400_000;
	type Outcome = [
		actionType: string,
		state: Doc<"path_steps">["state"],
		params?: unknown,
	];

	async function pastKindling(
		user: SeededUser,
		daysAgo: number,
		outcomes: Outcome[],
		over: { status?: Doc<"paths">["status"]; sessionId?: Id<"sessions"> } = {}
	): Promise<Id<"sessions">> {
		const sessionId =
			over.sessionId ??
			(await seedSession(user.root, user.profileId, { state: "completed" }));
		await user.root.run(async (ctx) => {
			const pathId = await ctx.db.insert("paths", {
				emotionalProfileId: user.profileId,
				generatedAt: Date.now() - daysAgo * DAY,
				model: "test",
				modelVersion: "test",
				sessionId,
				status: over.status ?? "replaced",
			});
			for (const [i, [actionType, state, params]] of outcomes.entries()) {
				await ctx.db.insert("path_steps", {
					actionType,
					order: i + 1,
					params: params ?? {},
					pathId,
					state,
					why: WHY,
				});
			}
		});
		return sessionId;
	}

	const captured = async (user: SeededUser, sessionId: Id<"sessions">) => {
		const { posthog } = await import("../posthog");
		const capture = vi.spyOn(posthog, "capture");
		await generate(user, sessionId);
		const prompt = String(
			must(stub.requests.at(-1), "a model request").messages[0].content
		);
		const event = capture.mock.calls
			.map(([, e]) => e)
			.find((e) => e.event === "path_generated");
		return {
			prompt,
			props: event?.properties as {
				historyKinds: string[];
				withheld: string[];
			},
		};
	};

	async function matchedOld(user: SeededUser, personalMemoryEnabled: boolean) {
		await user.root.run(async (ctx) => {
			const prefs = must(
				await ctx.db
					.query("preferences")
					.withIndex("by_profile", (q) =>
						q.eq("emotionalProfileId", user.profileId)
					)
					.unique(),
				"preferences"
			);
			await ctx.db.patch("preferences", prefs._id, { personalMemoryEnabled });
		});
		const matched = await pastKindling(user, 60, [["bridge", "done"]]);
		for (let i = 0; i < 10; i++) {
			await pastKindling(user, 10 - i * 0.5, [["breathing", "done"]]);
		}
		const sessionId = await seedSession(user.root, user.profileId, {
			state: "confirmed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, {
			episodicMatchKeys: [matched],
			suggestedSpecialty: "burnout",
			supportNeed: "light",
		});
		return (await captured(user, sessionId)).prompt;
	}

	it("reads only the recent kindlings with personal memory off", async () => {
		expect(await matchedOld(await asNewUser(), false)).not.toContain(
			"- bridge: tended"
		);
	});

	describe("the binder's pick (#566)", () => {
		const boundSlug = async (
			user: SeededUser,
			sessionId: Id<"sessions">,
			actionType: string,
			twigs: ReturnType<typeof twig>[]
		) => {
			stub.reply = JSON.stringify(twigs);
			await generate(user, sessionId);
			const active = must(
				(await readPaths(user)).find(
					(p) => p.status === "active" && p.sessionId === sessionId
				),
				"the active path"
			);
			const step = must(
				(await readSteps(user, active._id)).find(
					(t) => t.actionType === actionType
				),
				`a ${actionType} step`
			);
			return (step.params as { slug: string }).slug;
		};

		const tonight = async (user: SeededUser, thematicTags: string[] = []) => {
			const sessionId = await seedSession(user.root, user.profileId, {
				state: "confirmed",
			});
			await seedMetadata(user.root, sessionId, user.profileId, {
				suggestedSpecialty: "burnout",
				supportNeed: "light",
				thematicTags,
			});
			return sessionId;
		};

		describe("a track never comes twice in a row", () => {
			const TOPIC = "music_topic_sleep_rest";
			const boundTrack = (user: SeededUser, sessionId: Id<"sessions">) =>
				boundSlug(user, sessionId, TOPIC, [
					twig(TOPIC, 1),
					twig("breathing", 2),
					twig("bridge", 3),
				]);
			const listener = async () => {
				const user = await asNewUser();
				await seedCatalogue(user);
				return user;
			};
			async function coldTrack() {
				const user = await listener();
				const seeded = await boundTrack(user, await tonight(user));
				const other = must(
					manifest.find((t) => t.topic === TOPIC && t.slug !== seeded),
					"the topic's other track"
				).slug;
				return { other, seeded };
			}

			it("a re-run of tonight's own session binds the same track", async () => {
				const { seeded } = await coldTrack();
				const user = await listener();
				const sessionId = await tonight(user);
				await pastKindling(user, 0, [[TOPIC, "pending", { slug: seeded }]], {
					sessionId,
					status: "active",
				});
				expect(await boundTrack(user, sessionId)).toBe(seeded);
			});
		});
	});
});

describe("the read twig binds on meaning (#568)", () => {
	interface Spec {
		active?: boolean;
		facet?: boolean;
		finished?: boolean;
		slug: string;
	}
	const seedEntries = (user: SeededUser, specs: Spec[]) =>
		user.root.run(async (ctx) => {
			const ids: Record<string, Id<"library_entries">> = {};
			for (const { slug, facet, active = true, finished } of specs) {
				const entryId = await ctx.db.insert("library_entries", {
					active,
					dek: "D",
					kind: "advice",
					lastReviewedAt: 1,
					primarySubject: "anxiety",
					readMin: 4,
					reuse: "adapted",
					searchText: slug,
					slug,
					title: "T",
				} as Doc<"library_entries">);
				if (facet) {
					await ctx.db.insert("library_entry_facets", {
						axis: "emotion",
						entryId,
						slug: "anxiety",
					});
				}
				if (finished) {
					await ctx.db.insert("library_reads", {
						emotionalProfileId: user.profileId,
						entryId,
						finishedAt: 1,
						helped: false,
						saved: false,
					});
				}
				ids[slug] = entryId;
			}
			return ids;
		});

	const session = async (
		user: SeededUser,
		over: Partial<Doc<"emotional_metadata">> = {}
	) => {
		const sessionId = await seedSession(user.root, user.profileId, {
			rawInput: "a dread I can't name sits on my chest every morning",
			state: "confirmed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, {
			suggestedSpecialty: "burnout",
			supportNeed: "light",
			...over,
		});
		return sessionId;
	};

	async function run(user: SeededUser, sessionId: Id<"sessions">) {
		stub.reply = JSON.stringify([
			twig("read", 1),
			twig("breathing", 2),
			twig("xolacer", 3),
			twig("bridge", 4),
		]);
		await generate(user, sessionId);
		const active = must(
			(await readPaths(user)).find((p) => p.status === "active"),
			"the active path"
		);
		const read = (await readSteps(user, active._id)).find(
			(t) => t.actionType === "read"
		);
		const logged = must(
			stub.events.find((e) => e.event === "path_generated"),
			"a path_generated event"
		).properties;
		return {
			logged,
			slug: read ? (read.params as { slug: string }).slug : null,
		};
	}

	it("binds the closest entry by its best chunk, though it shares no facet; never a retired or finished one", async () => {
		const user = await asNewUser();
		const ids = await seedEntries(user, [
			{ facet: true, slug: "on-facet" },
			{ slug: "on-dread" },
			{ active: false, slug: "retired" },
			{ finished: true, slug: "finished" },
		]);
		stub.libraryHits = [
			{ key: ids.retired, scores: [0.95] },
			{ key: ids.finished, scores: [0.9] },
			{ key: ids["on-dread"], scores: [0.2, 0.62] },
		];
		const { slug } = await run(user, await session(user));
		expect(slug).toBe("on-dread");
	});

	it("an elevated session gets no read twig and never searches", async () => {
		const user = await asNewUser();
		const ids = await seedEntries(user, [
			{ facet: true, slug: "on-facet" },
			{ slug: "on-dread" },
		]);
		stub.libraryHits = [{ key: ids["on-dread"], scores: [0.9] }];
		const { slug } = await run(
			user,
			await session(user, { safeguardLevel: "elevated" })
		);
		expect(slug).toBeNull();
	});
});

describe("tracks bind on meaning inside the picked topic (#572)", () => {
	const TOPIC = "audio_topic_anxiety_relief";
	type Spec = Partial<Doc<"audio_tracks">> & { slug: string };
	const seedTracks = (user: SeededUser, specs: Spec[]) =>
		user.root.run(async (ctx) => {
			const ids: Record<string, Id<"audio_tracks">> = {};
			for (const spec of specs) {
				ids[spec.slug] = await ctx.db.insert("audio_tracks", {
					active: true,
					durationSec: 60,
					family: "support",
					key: "k",
					sha256: "s",
					sourceTags: [],
					tags: [],
					thumbKey: "t",
					thumbSha256: "ts",
					title: `Title ${spec.slug}`,
					topic: TOPIC,
					...spec,
				});
			}
			return ids;
		});

	const session = async (user: SeededUser) => {
		const sessionId = await seedSession(user.root, user.profileId, {
			rawInput: "a dread I can't name sits on my chest every morning",
			state: "confirmed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, {
			primaryEmotion: "anxiety",
			suggestedSpecialty: "burnout",
			supportNeed: "light",
			thematicTags: [],
		});
		return sessionId;
	};

	async function run(user: SeededUser) {
		stub.reply = JSON.stringify([
			twig(TOPIC, 1),
			twig("breathing", 2),
			twig("xolacer", 3),
			twig("bridge", 4),
		]);
		await generate(user, await session(user));
		const active = must(
			(await readPaths(user)).find((p) => p.status === "active"),
			"the active path"
		);
		const step = must(
			(await readSteps(user, active._id)).find((t) => t.actionType === TOPIC),
			`a ${TOPIC} step`
		);
		const logged = must(
			stub.events.find((e) => e.event === "path_generated"),
			"a path_generated event"
		).properties;
		return { logged, slug: (step.params as { slug: string }).slug };
	}

	it("binds the closest track in the topic over tag overlap, never another topic's, and logs the score", async () => {
		const user = await asNewUser();
		await seedTracks(user, [
			{ slug: "tagged", tags: ["anxiety"] },
			{ slug: "on-dread" },
			{ slug: "elsewhere", topic: "audio_topic_grief" },
		]);
		stub.trackHits = {
			[`track:${TOPIC}`]: [
				{ key: "on-dread", scores: [0.2, 0.58] },
				{ key: "elsewhere", scores: [0.99] },
			],
		};
		const { slug } = await run(user);
		expect(slug).toBe("on-dread");
	});
});
