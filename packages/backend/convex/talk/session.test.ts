// @vitest-environment edge-runtime
/**
 * A talk opened from a check-in (#1108) knows what it asked and what they
 * answered, for as long as that stays theirs to hear: each turn checks it
 * again. What can go wrong: forgetting the anchor mid-talk leaves its
 * question in every later turn.
 */
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => true));
/** The forget workflow never runs here. */
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_test" as never;
		cancel = async () => undefined;
	}
	return { ...real, WorkflowManager };
});

const QUESTION = "Did your walk round the block help?";

let user: SeededUser;
beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 9, 21, 12));
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	user = await asNewUser();
	workpoolTest.register(user.root, "memoryWork");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** A tool check-in about their walk, answered Not this time. */
async function answeredWalkCheckIn(): Promise<{
	cardId: Id<"follow_up_cards">;
	walk: Id<"memory_items">;
}> {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	return await user.root.run(async (ctx) => {
		const walk = await ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.8,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			quote: "the walk round the block helped",
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text: "A walk round the block helps them.",
			tool: {
				name: "your walk round the block",
				steps: ["Step outside"],
				whenToUse: "when work gets loud",
			},
			type: "tool",
			version: 1,
		});
		const cardId = await ctx.db.insert("follow_up_cards", {
			anchorAnswer: "not_this_time",
			anchorItemId: walk,
			anchorKind: "tool",
			anchorQuestion: QUESTION,
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			resolvedAt: Date.now(),
			sessionId,
			status: "resolved",
			tier: "standard",
			userResponse: "still_here",
			workflowId: "wf_talk" as WorkflowId,
		});
		return { cardId, walk };
	});
}

describe("a talk opened from a check-in", () => {
	it("hears the check-in while it is theirs, and not once its anchor is forgotten", async () => {
		const { cardId, walk } = await answeredWalkCheckIn();
		const { sessionId, talkKey } = await user.t.mutation(
			internal.talk.session.start,
			{ checkIn: cardId, secret: crypto.randomUUID(), startedAt: Date.now() }
		);
		const turn = () =>
			user.root.query(internal.talk.remember.forTurn, { sessionId, talkKey });

		const before = await turn();
		expect(before?.memory).toContain(`It asked them: "${QUESTION}"`);
		expect(before?.memory).toContain('They answered: "Not this time"');

		await user.t.mutation(api.memory.remember.forget, { itemId: walk });

		const after = await turn();
		expect(after?.memory).not.toContain("check-in");
		expect(after?.memory).not.toContain("walk");
		// The rest of what it knew stays.
		expect(after?.memory).toBe(
			before?.memory?.slice(0, before.memory.indexOf("\n\nThey opened"))
		);
	});
});
