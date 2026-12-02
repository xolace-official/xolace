// @vitest-environment edge-runtime
/**
 * Talk start (#594), gated by credits since #967, not Plus. Failure modes: a
 * free caller with credits is refused; one under the 2-minute minimum gets
 * a session, or reaches ElevenLabs for a token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { VOICE_CATALOG } from "../lib/elevenLabsVoices";
import { asNewUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const stub = vi.hoisted(() => ({ isPlus: true }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => stub.isPlus));

let elevenlabs: ReturnType<typeof vi.fn>;

beforeEach(() => {
	stub.isPlus = true;
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	vi.stubEnv("TALK_AGENT_ID", "agent");
	elevenlabs = vi.fn(async () => Response.json({ token: "tok" }));
	vi.stubGlobal("fetch", elevenlabs);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe("talk.live.start (#594)", () => {
	it("starts a talk for a Plus caller", async () => {
		const { t } = await asNewUser();
		const { token, sessionId, voiceId, speed } = await t.action(
			api.talk.live.start,
			{}
		);
		expect(token).toBe("tok");
		// This talk's voice and pace for the client's overrides (#603): the defaults.
		expect(voiceId).toBe(VOICE_CATALOG.vesper.elevenLabsId);
		expect(speed).toBe(1);
		const session = await t.run((ctx) => ctx.db.get("sessions", sessionId));
		expect(session?.entryType).toBe("talk");
	});

	it("starts a talk for a free caller with credits (#967)", async () => {
		stub.isPlus = false;
		const { t } = await asNewUser();
		const { token, ceilingS } = await t.action(api.talk.live.start, {});
		expect(token).toBe("tok");
		// The free allotment, under the 15-min cap.
		expect(ceilingS).toBe(300);
	});

	it("refuses a caller under the minimum before any session or token (#967)", async () => {
		stub.isPlus = false;
		const { t } = await asNewUser();
		const first = await t.action(api.talk.live.start, {});
		await t.mutation(internal.talk.time.settle, {
			conversationId: "conv_1",
			durationS: 181,
			talk: { sessionId: first.sessionId, talkKey: first.talkKey },
		});
		elevenlabs.mockClear();
		await expect(t.action(api.talk.live.start, {})).rejects.toThrow(
			"talk_time_used"
		);
		expect(elevenlabs).not.toHaveBeenCalled();
		const sessions = await t.run((ctx) => ctx.db.query("sessions").take(10));
		expect(sessions).toHaveLength(1);
	});
});
