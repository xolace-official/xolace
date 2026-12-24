import type { WorkflowId } from "@convex-dev/workflow";
// @vitest-environment edge-runtime
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, noopJob, revenuecatMock } from "../test/mocks.helpers";

interface Sent {
	emotionalProfileId: string;
	notification: {
		body: string;
		data: { logId: string; type: string };
		title: string;
	};
}
const pushes = vi.hoisted(() => [] as Sent[]);

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: (_ctx: unknown, args: Sent) => {
		pushes.push(args);
		return Promise.resolve();
	},
}));
vi.mock("../streamSetup", async (orig) => ({
	...(await orig<typeof import("../streamSetup")>()),
	addToXolaceChannel: noopJob(),
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 13, 12, 0);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	pushes.length = 0;
});
afterEach(() => vi.useRealTimers());

const setNotifications = (
	user: SeededUser,
	notifications: Partial<Doc<"preferences">["notifications"]>
) =>
	user.root.run(async (ctx) => {
		const p = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!p) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", p._id, {
			notifications: { ...p.notifications, ...notifications },
		});
	});

async function reachable(): Promise<SeededUser> {
	const user = await asNewUser();
	user.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	workpoolTest.register(user.root, "outreachPush");
	await setNotifications(user, {
		achievement: true,
		enabled: true,
		gentleReturn: true,
		milestone: true,
		patternNudge: true,
	});
	return user;
}

const drain = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

const outreachRows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("outreach")
			.withIndex("by_profile_created", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.take(50)
	);

const logRows = (user: SeededUser) =>
	user.root.run((ctx) => ctx.db.query("notification_log").take(50));

async function seedCard(
	user: SeededUser,
	overrides: Partial<Doc<"follow_up_cards">> = {}
) {
	const sessionId = await seedSession(user.root, user.profileId);
	const workflowId = `wf_${sessionId}` as WorkflowId;
	const cardId = await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "Your last session sounded heavy.",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "pending",
			tier: "standard",
			workflowId,
			...overrides,
		})
	);
	return { cardId, workflowId };
}

describe("schedule, deprecated (#764)", () => {
	it("delivers an old-args follow_up call through the layer as a nudge", async () => {
		const user = await reachable();
		await user.root.mutation(internal.notifications.schedule, {
			content: "How's it sitting now?",
			emotionalProfileId: user.profileId,
			followUpTier: "elevated",
			scheduledFor: Date.now(),
			triggerReason: "follow_up_elevated",
			type: "follow_up",
		});
		await drain(user);

		expect(pushes.map((p) => p.notification.data.type)).toEqual(["follow_up"]);
		const [row] = await outreachRows(user);
		expect(row).toMatchObject({
			intent: "nudge",
			outcome: "queued",
			tier: "elevated",
		});
		const logs = await logRows(user);
		expect(logs).toHaveLength(1);
		expect(logs[0]?.outreachId).toBe(row?._id);
	});

	it("lets an old-args acute follow_up through its own open escalation card's hold", async () => {
		const user = await reachable();
		const { cardId } = await seedCard(user, {
			escalationDerived: true,
			tier: "acute",
		});
		await user.root.mutation(internal.notifications.schedule, {
			content: "Checking in after last night.",
			emotionalProfileId: user.profileId,
			followUpTier: "acute",
			scheduledFor: Date.now(),
			triggerReason: "follow_up_acute",
			type: "follow_up",
		});
		await drain(user);

		const [row] = await outreachRows(user);
		expect(row).toMatchObject({
			followUpId: cardId,
			intent: "nudge",
			outcome: "queued",
		});
		expect(pushes.map((p) => p.notification.data.type)).toEqual(["follow_up"]);
	});
});

describe("the follow-up nudge sender (#764)", () => {
	it("still delivers from a sleeping workflow's unchanged args, one key per nudge", async () => {
		const user = await reachable();
		const { cardId, workflowId } = await seedCard(user, { tier: "acute" });
		await user.root.mutation(internal.followUps.sendFollowUpNudge, {
			workflowId,
		});
		await user.root.mutation(internal.followUps.sendFollowUpNudge, {
			workflowId,
		});
		await drain(user);

		expect(pushes.map((p) => p.notification.data.type)).toEqual([
			"follow_up",
			"follow_up",
		]);
		const rows = await outreachRows(user);
		expect(rows.map((r) => [r.intent, r.followUpId, r.dedupeKey])).toEqual([
			["nudge", cardId, `nudge:${cardId}:1`],
			["nudge", cardId, `nudge:${cardId}:2`],
		]);
	});
});

describe("the gentle-return and pattern crons (#764)", () => {
	const generations = (user: SeededUser) =>
		user.root.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").take(100)).filter(
				(f) => f.name.includes("generateNotification")
			)
		);

	async function lapsed(user: SeededUser) {
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, {
				lastSessionAt: Date.now() - 3 * DAY,
			})
		);
	}

	it("asks the layer first: no copy is written while an escalation holds", async () => {
		const user = await reachable();
		await lapsed(user);
		await seedCard(user, { escalationDerived: true });
		await user.root.mutation(
			internal.jobs.notificationTriggers.checkGentleReturn,
			{}
		);
		expect(await generations(user)).toEqual([]);
	});
});
