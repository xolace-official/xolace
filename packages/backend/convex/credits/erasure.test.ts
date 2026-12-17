// @vitest-environment edge-runtime
/**
 * What account deletion does to a person's credits records (#1008's guard
 * gap), through `jobs.accountDeletion.purgeUser`, with RevenueCat's REST API
 * stubbed. Failure modes: an open talk hold outlives its profile, or a
 * connected one goes uncounted in admin's usage; a pack grant or refund
 * keeps naming its owner, or goes, so the same store transaction can be
 * claimed again on a new account or its refund matches no grant; staff's
 * goodwill reason stays; someone else's records go too; the records lose
 * their owner while a hold could still pay a refund owed; more rows than
 * one pass takes are left behind.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { grantGoodwill } from "./credits";
import { CREDIT_RECORD_ERASE_BATCH, drainCreditRecords } from "./erasure";
import {
	packEvent,
	postPack,
	refundEvent,
	stubRevenueCat,
} from "./packs.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(false));
// Account deletion's push teardown: the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const PACK = "xolace_credits_240";
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 9, 21, 12));
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	rc = stubRevenueCat();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

/** Buys `PACK` as `transactionId` and grants it through the webhook. */
async function buy(user: SeededUser, transactionId: string) {
	rc.buy(user.profileId, { productId: PACK, transactionId });
	const res = await postPack(
		user,
		packEvent({
			appUserId: user.profileId,
			id: `evt_buy_${transactionId}`,
			productId: PACK,
			transactionId,
		})
	);
	expect(res.status).toBe(200);
}

const refund = (user: SeededUser, id: string, transactionId: string) =>
	postPack(
		user,
		refundEvent({
			appUserId: user.profileId,
			id,
			productId: PACK,
			transactionId,
		})
	);

const startTalk = (user: SeededUser) =>
	user.t.mutation(internal.talk.session.start, {
		secret: crypto.randomUUID(),
		startedAt: Date.now(),
	});

const goodwill = (user: SeededUser, credits: number, requestId: string) =>
	user.root.run(async (ctx) => {
		const grantId = await ctx.db.insert("credit_goodwill_grants", {
			adminClerkUserId: "user_staff",
			createdAt: Date.now(),
			credits,
			emotionalProfileId: user.profileId,
			reason: "Their talk dropped twice in a row",
			requestId,
		});
		await grantGoodwill(ctx, {
			credits,
			grantId,
			profileId: user.profileId,
		});
		return grantId;
	});

/** Account deletion past its grace period: one pass of the drain. */
async function deleteAccount(user: SeededUser) {
	await user.root.run((ctx) =>
		ctx.db.patch("users", user.userId, { accountStatus: "purging" })
	);
	await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
		userId: user.userId,
	});
}

const profileGone = async (user: SeededUser) =>
	(await user.root.run((ctx) =>
		ctx.db.get("emotional_profiles", user.profileId)
	)) === null;

const byTransaction = (
	user: SeededUser,
	table: "credit_pack_grants" | "credit_pack_refunds",
	transactionId: string
) =>
	user.root.run((ctx) =>
		ctx.db
			.query(table)
			.withIndex("by_transactionId", (q) =>
				q.eq("transactionId", transactionId)
			)
			.collect()
	);

const rowsOf = (
	user: SeededUser,
	table:
		| "talk_charges"
		| "credit_goodwill_grants"
		| "credit_pack_grants"
		| "credit_pack_refunds"
) =>
	user.root.run((ctx) =>
		ctx.db
			.query(table)
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

describe("account deletion and talk holds", () => {
	it("releases an open talk hold before the profile goes", async () => {
		const user = await asNewUser();
		await startTalk(user);
		expect(await rowsOf(user, "talk_charges")).toHaveLength(1);

		await deleteAccount(user);

		expect(await profileGone(user)).toBe(true);
		expect(await rowsOf(user, "talk_charges")).toEqual([]);
	});

	it("counts a connected talk it releases as unreported in admin's usage", async () => {
		const user = await asNewUser();
		const { sessionId, talkKey } = await startTalk(user);
		await user.root.run((ctx) =>
			ctx.db.insert("talk_conversations", {
				conversationId: "conv_1",
				sessionId: sessionId as Id<"sessions">,
				talkKey,
			})
		);

		await deleteAccount(user);

		const usage = await user.root.run((ctx) =>
			ctx.db.query("talk_usage_months").collect()
		);
		expect(usage.reduce((n, r) => n + (r.unreportedTalks ?? 0), 0)).toBe(1);
	});
});

describe("account deletion and credits records", () => {
	it("keeps pack grants and refunds without their owner, and drops goodwill grants", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		await buy(user, "txn_1");
		await buy(user, "txn_2");
		await refund(user, "evt_r2", "txn_2");
		await goodwill(user, 60, "req_1");
		await buy(other, "txn_o");
		await goodwill(other, 30, "req_o");

		await deleteAccount(user);

		expect(await profileGone(user)).toBe(true);
		for (const table of [
			"credit_goodwill_grants",
			"credit_pack_grants",
			"credit_pack_refunds",
		] as const) {
			expect(await rowsOf(user, table)).toEqual([]);
		}
		const [grant] = await byTransaction(user, "credit_pack_grants", "txn_1");
		expect(grant).toMatchObject({ credits: 240, productId: PACK });
		expect(grant?.emotionalProfileId).toBeUndefined();
		const [refunded] = await byTransaction(
			user,
			"credit_pack_refunds",
			"txn_2"
		);
		expect(refunded).toMatchObject({ requested: 240, takenBack: 240 });
		expect(refunded?.emotionalProfileId).toBeUndefined();
		expect(await rowsOf(other, "credit_pack_grants")).toHaveLength(1);
		expect(await rowsOf(other, "credit_goodwill_grants")).toHaveLength(1);
	});

	it("never grants a deleted account's pack again, to a new account on the same store account", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await deleteAccount(user);

		const next = await asNewUser(2, user.root);
		rc.buy(next.profileId, { productId: PACK, transactionId: "txn_1" });
		expect(await next.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 0,
		});
		const redelivered = packEvent({
			appUserId: next.profileId,
			id: "evt_moved",
			productId: PACK,
			transactionId: "txn_1",
		});
		expect((await postPack(next, redelivered)).status).toBe(200);
		expect(
			await next.t.query(api.credits.balance.mine, { now: Date.now() })
		).toMatchObject({ purchased: 0 });
	});

	it("records a later store refund against the kept grant, taking nothing", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await deleteAccount(user);
		const error = vi.spyOn(console, "error").mockImplementation(() => null);

		expect((await refund(user, "evt_r1", "txn_1")).status).toBe(200);

		expect(await byTransaction(user, "credit_pack_refunds", "txn_1")).toEqual([
			expect.objectContaining({ requested: 240, takenBack: 0 }),
		]);
		expect(error).not.toHaveBeenCalledWith(
			expect.stringContaining("matches no grant")
		);
		error.mockRestore();
	});

	it("waits while a hold is open, so a refund still owed is paid first", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		const opening = await startTalk(user); // holds every credit, the pack's included
		await refund(user, "evt_r1", "txn_1");
		expect(await rowsOf(user, "credit_pack_refunds")).toEqual([
			expect.objectContaining({ owed: 240, takenBack: 0 }),
		]);

		expect(
			await user.root.run((ctx) => drainCreditRecords(ctx, user.profileId))
		).toBe(true);
		expect(await rowsOf(user, "credit_pack_refunds")).toHaveLength(1);

		// The talk settles unused: the refund takes its 240 from what comes back.
		await user.root.mutation(internal.talk.time.settle, {
			conversationId: `conv_${opening.talkKey}`,
			durationS: 0,
			talk: { sessionId: opening.sessionId, talkKey: opening.talkKey },
		});
		expect(await rowsOf(user, "credit_pack_refunds")).toEqual([
			expect.objectContaining({ owed: 0, takenBack: 240 }),
		]);
		expect(
			await user.root.run((ctx) => drainCreditRecords(ctx, user.profileId))
		).toBe(false);
		expect(await rowsOf(user, "credit_pack_refunds")).toEqual([]);
	});

	it("drains more rows than one pass takes", async () => {
		const user = await asNewUser();
		const count = CREDIT_RECORD_ERASE_BATCH * 2 + 3;
		await user.root.run(async (ctx) => {
			for (let i = 0; i < count; i++) {
				await ctx.db.insert("credit_goodwill_grants", {
					adminClerkUserId: "user_staff",
					createdAt: Date.now(),
					credits: 1,
					emotionalProfileId: user.profileId,
					reason: "goodwill",
					requestId: `req_${i}`,
				});
			}
		});

		let passes = 0;
		while (
			await user.root.run((ctx) => drainCreditRecords(ctx, user.profileId))
		) {
			passes += 1;
		}

		expect(passes).toBe(2);
		expect(await rowsOf(user, "credit_goodwill_grants")).toEqual([]);
	});
});
