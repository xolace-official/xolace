// @vitest-environment edge-runtime
/**
 * "Slow down" in a talk (#603): it lands only through the talk's own key and
 * never on a closed talk.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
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

const startTalk = (user: SeededUser) =>
	user.t.mutation(internal.talk.session.start, {
		secret: crypto.randomUUID(),
		startedAt: Date.now(),
	});

const key = ({
	sessionId,
	talkKey,
}: {
	sessionId: string;
	talkKey: string;
}) => ({ sessionId, talkKey });

const end = (user: SeededUser, sessionId: Doc<"sessions">["_id"]) =>
	user.t.mutation(internal.talk.session.abandon, { sessionId });

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("the companion's pace", () => {
	it("slow down refuses a wrong key and a closed talk", async () => {
		const user = await asNewUser();
		const talk = await startTalk(user);
		expect(
			(
				await user.root.mutation(internal.talk.companion.slowDown, {
					...key(talk),
					talkKey: "nope",
				})
			).ok
		).toBe(false);
		await end(user, talk.sessionId);
		expect(
			(await user.root.mutation(internal.talk.companion.slowDown, key(talk))).ok
		).toBe(false);
		expect((await startTalk(user)).speed).toBe(1);
	});
});
