// @vitest-environment edge-runtime
/**
 * Signing a gift with a name and a note (#1026), through the functions the
 * app calls, with the letters check's model calls and RevenueCat stubbed.
 * Failure modes: a note the letters check refuses goes out anyway, or is
 * refused without a reason the giver can act on; a client skips the check
 * and signs with words that never passed it; the name and note land on
 * someone else's gift, or change once set; a gift the webhook recorded first
 * never gains them; the claimer doesn't see them; they outlive the giver's
 * account.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { WordsVerdict } from "../ai/intake/read";
import type { LetterVerdict } from "../ai/letters/check";
import { packEvent, postPack, stubRevenueCat } from "../credits/packs.helpers";
import { GIFT_NOTE_MAX_CHARS } from "../lib/shared";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { SIGNATURE_CHECK_TTL_MS } from "./sign";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...(await mocks()).rateLimiterMock(),
}));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

/** The letters check's two halves: what they answer, and the words they saw. */
const check = vi.hoisted(() => ({
	safety: {} as WordsVerdict,
	seen: [] as string[],
	verdict: null as LetterVerdict | null,
}));
vi.mock("../ai/letters/run", () => ({
	classifyLetter: async () => null,
	letterCheckDeps: {
		classify: async (text: string) => {
			check.seen.push(text);
			return check.verdict;
		},
		safety: async () => check.safety,
	},
}));

const GIFT = "xolace_gift_credits_240";
const NOTE = "Happy birthday, Ama. Thinking of you this week.";
const NAME = "Kofi";
const PASSES: LetterVerdict = {
	crisisMention: "none",
	fixable: null,
	hostile: false,
	language: "en",
};
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 7, 12));
	rc = stubRevenueCat();
	check.safety = { level: "none", resources: [], unavailable: false };
	check.seen = [];
	check.verdict = PASSES;
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const checkSignature = (
	user: SeededUser,
	signature: { name?: string; note?: string }
) => user.t.action(api.gifts.sign.check, signature);

const sign = (
	user: SeededUser,
	giftId: Id<"gifts">,
	signature: { name?: string; note?: string } = { name: NAME, note: NOTE }
) => user.t.mutation(api.gifts.sign.sign, { giftId, ...signature });

const giftRow = (user: SeededUser, giftId: Id<"gifts">) =>
	user.root.run((ctx) => ctx.db.get("gifts", giftId));

/** The giver's newest gift, once recorded. */
async function newestGift(user: SeededUser) {
	const [gift] = await user.t.query(api.gifts.give.given, {});
	if (!gift) {
		throw new Error("the gift should be recorded");
	}
	return gift;
}

/** Buys a gift the app records right after the purchase; resolves to it. */
async function boughtByApp(user: SeededUser, transactionId = "txn_1") {
	rc.buy(user.profileId, { productId: GIFT, transactionId });
	await user.t.action(api.gifts.give.recordPurchases, {});
	return await newestGift(user);
}

describe("checking a name and note before payment (#1026)", () => {
	it("passes words the letters check passes, the name with the note", async () => {
		const user = await asNewUser();

		expect(await checkSignature(user, { name: NAME, note: NOTE })).toEqual({
			ok: true,
		});
		// The check reads what the recipient will: the note, signed.
		expect(check.seen).toEqual([`${NOTE}\n\n— ${NAME}`]);
	});

	it("refuses a note the check holds as hostile, with a line to edit by", async () => {
		const user = await asNewUser();
		check.verdict = { ...PASSES, hostile: true };

		const answer = await checkSignature(user, { note: "You are worthless." });

		expect(answer).toMatchObject({ ok: false, reason: "hostile" });
		expect(answer.ok || answer.line.length > 0).toBe(true);
	});

	it("refuses a note moderation rejects, as the letters check does", async () => {
		const user = await asNewUser();
		check.safety = { ...check.safety, rejected: true };

		expect(await checkSignature(user, { note: NOTE })).toMatchObject({
			ok: false,
			reason: "hostile",
		});
	});

	it("refuses contact details and links, but not names or birthday wishes", async () => {
		const user = await asNewUser();
		expect(
			await checkSignature(user, { note: "Text me on 024 555 0199" })
		).toMatchObject({ ok: false, reason: "contact" });
		expect(
			await checkSignature(user, { note: "Look at https://example.com" })
		).toMatchObject({ ok: false, reason: "link" });

		// A letter to a stranger can't name anyone or wander off topic; a
		// gift's note to someone the giver knows may.
		check.verdict = { ...PASSES, fixable: "identifying" };
		expect(await checkSignature(user, { note: NOTE })).toEqual({ ok: true });
		check.verdict = { ...PASSES, fixable: "off_topic" };
		expect(await checkSignature(user, { note: NOTE })).toEqual({ ok: true });
	});

	it("refuses when the check can't finish, so nothing unchecked is signed", async () => {
		const user = await asNewUser();
		check.verdict = null;

		expect(await checkSignature(user, { note: NOTE })).toMatchObject({
			ok: false,
			reason: "unavailable",
		});
	});

	it("refuses a category a gift refuses even when one it allows was flagged first", async () => {
		const user = await asNewUser();
		check.verdict = {
			...PASSES,
			fixable: "identifying",
			flagged: ["identifying", "medical"],
		};

		expect(await checkSignature(user, { note: NOTE })).toMatchObject({
			ok: false,
			reason: "medical",
		});
	});

	it("never lets a category a gift allows pass a check moderation couldn't finish", async () => {
		const user = await asNewUser();
		check.verdict = { ...PASSES, fixable: "off_topic", flagged: ["off_topic"] };
		check.safety = { ...check.safety, moderationUnavailable: true };

		expect(await checkSignature(user, { note: NOTE })).toMatchObject({
			ok: false,
			reason: "unavailable",
		});
	});

	it("keeps no passed check for a giver whose account began going while the model ran", async () => {
		const user = await asNewUser();
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, {
				erasedAt: Date.now(),
			})
		);

		await user.root.mutation(internal.gifts.sign.passed, {
			hash: "late",
			profileId: user.profileId,
		});

		expect(
			await user.root.run((ctx) =>
				ctx.db.query("gift_signature_checks").collect()
			)
		).toEqual([]);
	});

	it("refuses words that read as a crisis, and raises care, never storing them", async () => {
		const user = await asNewUser();
		check.safety = { level: "crisis", resources: [], unavailable: false };

		expect(await checkSignature(user, { note: NOTE })).toMatchObject({
			ok: false,
			reason: "risk",
		});
		const events = await user.root.run((ctx) =>
			ctx.db
				.query("escalation_events")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect()
		);
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			actionTaken: "crisis_line_presented",
			source: "gift",
		});
		expect(JSON.stringify(events)).not.toContain(NOTE);
	});

	it("checks the name too, alone", async () => {
		const user = await asNewUser();
		check.verdict = { ...PASSES, hostile: true };

		expect(await checkSignature(user, { name: "an insult" })).toMatchObject({
			ok: false,
			reason: "hostile",
		});
		expect(check.seen).toEqual(["— an insult"]);
	});

	it("passes an empty signature without asking the model", async () => {
		const user = await asNewUser();

		expect(await checkSignature(user, { name: "  ", note: "" })).toEqual({
			ok: true,
		});
		expect(check.seen).toEqual([]);
	});

	it("refuses a note over the limit before asking the model", async () => {
		const user = await asNewUser();

		await expect(
			checkSignature(user, { note: "a".repeat(GIFT_NOTE_MAX_CHARS + 1) })
		).rejects.toThrow();
		expect(check.seen).toEqual([]);
	});
});

describe("signing the gift just bought (#1026)", () => {
	it("adds the name and note when the app records the gift first", async () => {
		const user = await asNewUser();
		await checkSignature(user, { name: NAME, note: NOTE });
		const gift = await boughtByApp(user);

		expect(await sign(user, gift.id)).toBe("signed");
		expect(await giftRow(user, gift.id)).toMatchObject({
			name: NAME,
			note: NOTE,
		});
	});

	it("adds them to a gift the webhook recorded first, without them", async () => {
		const user = await asNewUser();
		await checkSignature(user, { name: NAME, note: NOTE });
		rc.buy(user.profileId, { productId: GIFT, transactionId: "txn_1" });
		await postPack(
			user,
			packEvent({
				appUserId: user.profileId,
				id: "evt_1",
				productId: GIFT,
				transactionId: "txn_1",
			})
		);
		const gift = await newestGift(user);
		expect(await giftRow(user, gift.id)).not.toHaveProperty("note");

		// The app's post-purchase action finds it recorded, then signs it.
		expect(await user.t.action(api.gifts.give.recordPurchases, {})).toEqual({
			recorded: 0,
		});
		expect(await sign(user, gift.id)).toBe("signed");
		expect(await giftRow(user, gift.id)).toMatchObject({
			name: NAME,
			note: NOTE,
		});
	});

	it("signs with a name alone, or a note alone, trimmed", async () => {
		const user = await asNewUser();
		await checkSignature(user, { name: ` ${NAME} ` });
		const gift = await boughtByApp(user);

		expect(await sign(user, gift.id, { name: `${NAME}  `, note: " " })).toBe(
			"signed"
		);
		const row = await giftRow(user, gift.id);
		expect(row?.name).toBe(NAME);
		expect(row).not.toHaveProperty("note");
	});

	it("leaves a gift whose signature never arrives valid and unsigned", async () => {
		const user = await asNewUser();
		const recipient = await asNewUser(2, user.root);
		const gift = await boughtByApp(user);

		expect(
			await recipient.t.mutation(api.gifts.claim.preview, { code: gift.code })
		).toEqual({
			claimed: false,
			gift: { credits: 240, kind: "credits" },
			ok: true,
		});
	});
});

describe("what can't sign a gift (#1026)", () => {
	it("refuses words that never passed the check", async () => {
		const user = await asNewUser();
		await checkSignature(user, { name: NAME, note: NOTE });
		const gift = await boughtByApp(user);

		expect(await sign(user, gift.id, { name: NAME, note: "Other words" })).toBe(
			"not_checked"
		);
		expect(await sign(user, gift.id, { name: NAME })).toBe("not_checked");
		expect(await giftRow(user, gift.id)).not.toHaveProperty("name");
	});

	it("refuses words the check refused", async () => {
		const user = await asNewUser();
		check.verdict = { ...PASSES, hostile: true };
		await checkSignature(user, { note: NOTE });
		const gift = await boughtByApp(user);

		expect(await sign(user, gift.id, { note: NOTE })).toBe("not_checked");
	});

	it("refuses a check that passed more than a day ago", async () => {
		const user = await asNewUser();
		await checkSignature(user, { name: NAME, note: NOTE });
		const gift = await boughtByApp(user);

		vi.setSystemTime(Date.now() + SIGNATURE_CHECK_TTL_MS + 1);
		expect(await sign(user, gift.id)).toBe("not_checked");
	});

	it("refuses someone else's gift, which stays unsigned", async () => {
		const giver = await asNewUser();
		const other = await asNewUser(2, giver.root);
		const gift = await boughtByApp(giver);
		// The other person's words passed: they still can't sign this gift.
		await checkSignature(other, { name: NAME, note: NOTE });

		expect(await sign(other, gift.id)).toBe("not_giver");
		expect(await giftRow(giver, gift.id)).not.toHaveProperty("note");
	});

	it("signs only a gift recorded after the check passed", async () => {
		const user = await asNewUser();
		const older = await boughtByApp(user, "txn_old");
		vi.setSystemTime(Date.now() + 60_000);
		await checkSignature(user, { name: NAME, note: NOTE });

		expect(await sign(user, older.id)).toBe("not_checked");
		expect(await giftRow(user, older.id)).not.toHaveProperty("name");
	});

	it("signs one gift per check", async () => {
		const user = await asNewUser();
		await checkSignature(user, { name: NAME, note: NOTE });
		const first = await boughtByApp(user, "txn_1");
		const second = await boughtByApp(user, "txn_2");

		expect(await sign(user, second.id)).toBe("signed");
		expect(await sign(user, first.id)).toBe("not_checked");
		// The same words checked again sign the next one.
		await checkSignature(user, { name: NAME, note: NOTE });
		expect(await sign(user, first.id)).toBe("signed");
	});

	it("leaves a gift claimed before it was signed as it was", async () => {
		const giver = await asNewUser();
		const recipient = await asNewUser(2, giver.root);
		await checkSignature(giver, { name: NAME, note: NOTE });
		const gift = await boughtByApp(giver);
		await recipient.t.mutation(api.gifts.claim.claim, { code: gift.code });

		expect(await sign(giver, gift.id)).toBe("not_unclaimed");
		expect(await giftRow(giver, gift.id)).not.toHaveProperty("note");
	});

	it("changes nothing once the gift is signed", async () => {
		const user = await asNewUser();
		await checkSignature(user, { name: NAME, note: NOTE });
		await checkSignature(user, { note: "Second thoughts" });
		const gift = await boughtByApp(user);
		await sign(user, gift.id);

		expect(await sign(user, gift.id, { note: "Second thoughts" })).toBe(
			"already_signed"
		);
		expect(await giftRow(user, gift.id)).toMatchObject({
			name: NAME,
			note: NOTE,
		});
	});
});

describe("whoever holds the code sees the signature (#1026)", () => {
	it("shows the name and note on the claim sheet, before and after claiming", async () => {
		const giver = await asNewUser();
		const recipient = await asNewUser(2, giver.root);
		await checkSignature(giver, { name: NAME, note: NOTE });
		const gift = await boughtByApp(giver);
		await sign(giver, gift.id);

		const signed = {
			claimed: false,
			gift: { credits: 240, kind: "credits", name: NAME, note: NOTE },
			ok: true,
		};
		expect(
			await recipient.t.mutation(api.gifts.claim.preview, { code: gift.code })
		).toEqual(signed);
		expect(
			await recipient.t.mutation(api.gifts.claim.claim, { code: gift.code })
		).toEqual({ ...signed, claimed: true });
	});
});

describe("a giver's account deletion (#1026)", () => {
	it("erases the name, the note and the passed checks; the gift stays claimable", async () => {
		vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
		const giver = await asNewUser();
		const recipient = await asNewUser(2, giver.root);
		await checkSignature(giver, { name: NAME, note: NOTE });
		const gift = await boughtByApp(giver);
		await sign(giver, gift.id);

		await giver.root.run((ctx) =>
			ctx.db.patch("users", giver.userId, { accountStatus: "purging" })
		);
		await giver.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: giver.userId,
		});

		const row = await giftRow(giver, gift.id);
		expect(row).toMatchObject({ status: "unclaimed" });
		expect(row).not.toHaveProperty("name");
		expect(row).not.toHaveProperty("note");
		expect(
			await giver.root.run((ctx) =>
				ctx.db.query("gift_signature_checks").collect()
			)
		).toEqual([]);
		expect(
			await recipient.t.mutation(api.gifts.claim.preview, { code: gift.code })
		).toEqual({
			claimed: false,
			gift: { credits: 240, kind: "credits" },
			ok: true,
		});
	});
});
