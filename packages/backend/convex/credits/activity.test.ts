// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { grantGoodwill } from "./credits";
import { packEvent, postPack, stubRevenueCat } from "./packs.helpers";

const plus = vi.hoisted(() => ({ on: false }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

const MID_OCT = Date.UTC(2026, 9, 21, 12);
const MINUTE = 60 * 1000;
const PACK = "xolace_credits_1200";

let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	plus.on = false;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	rc = stubRevenueCat();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const activity = async (user: SeededUser, limit?: number) =>
	(await user.t.query(api.credits.activity.mine, { limit })).map(
		({ credits, kind, pending }) => ({ credits, kind, pending })
	);

const later = (minutes = 1) => vi.setSystemTime(Date.now() + minutes * MINUTE);

describe("credit activity (#970)", () => {
	it("a goodwill grant is given once per grant id", async () => {
		const user = await asNewUser();
		const give = () =>
			user.root.run((ctx) =>
				grantGoodwill(ctx, {
					credits: 600,
					grantId: "grant_1",
					profileId: user.profileId,
				})
			);
		await give();
		await give();
		const { purchased } = await user.t.query(api.credits.balance.mine, {
			now: Date.now(),
		});
		expect(purchased).toBe(600);
	});

	it("shows only the caller's own activity", async () => {
		const mine = await asNewUser(1);
		const theirs = await asNewUser(2, mine.root);
		await refillNow(mine);
		later();
		await buy(theirs, "txn_theirs");
		later();
		await talkFor(theirs, 60);
		expect(await activity(mine)).toEqual([
			{ credits: 300, kind: "refill", pending: false },
		]);
	});

	it("refuses a signed-out caller", async () => {
		const user = await asNewUser();
		await expect(
			user.root.query(api.credits.activity.mine, {})
		).rejects.toThrow();
	});
});

const startTalk = (user: SeededUser) =>
	user.t.mutation(internal.talk.session.start, {
		secret: crypto.randomUUID(),
		startedAt: Date.now(),
	});

const settle = (
	user: SeededUser,
	{ sessionId, talkKey }: { sessionId: string; talkKey: string },
	durationS: number
) =>
	user.root.mutation(internal.talk.time.settle, {
		conversationId: `conv_${talkKey}`,
		durationS,
		talk: { sessionId, talkKey },
	});

async function buy(user: SeededUser, transactionId: string, productId = PACK) {
	rc.buy(user.profileId, { productId, transactionId });
	const res = await postPack(
		user,
		packEvent({
			appUserId: user.profileId,
			id: `evt_${transactionId}`,
			productId,
			transactionId,
		})
	);
	expect(res.status).toBe(200);
}

const refillNow = (user: SeededUser) => talkFor(user, 0);

async function talkFor(user: SeededUser, seconds: number) {
	const opening = await startTalk(user);
	later();
	await settle(user, opening, seconds);
}
