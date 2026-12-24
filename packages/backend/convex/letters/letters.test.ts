// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { WordsVerdict } from "../ai/intake/read";
import type { LetterVerdict } from "../ai/letters/check";
import { letterPhrasePeak } from "../ai/letters/floor";
import { expectCode } from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	rateLimiterMock,
} from "../test/mocks.helpers";
import { FIXABLE_LINES } from "./lines";
import { DAY_MS } from "./rules";

const VALIDATOR_ERROR = /Validator error/;

const stub = vi.hoisted(() => ({
	classify: 0,
	limitOk: true,
	safety: {
		level: "none",
		resources: [],
		unavailable: false,
	} as WordsVerdict,
	verdict: {
		crisisMention: "none",
		fixable: null,
		hostile: false,
		language: "en",
	} as LetterVerdict | null,
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => ({ ok: stub.limitOk })),
}));
vi.mock("../ai/letters/run", () => ({
	classifyLetter: async () => null,
	letterCheckDeps: {
		classify: () => {
			stub.classify += 1;
			return Promise.resolve(stub.verdict);
		},
		safety: async () => stub.safety,
	},
}));

const NOW = Date.UTC(2026, 10, 19, 12);

const KIND_LETTER =
	"I don't know what you're carrying tonight, but the night ends. Be gentle with yourself.";
const OTHER_LETTER =
	"Some days are long and some are short. You don't have to be strong for all of them.";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	stub.classify = 0;
	stub.limitOk = true;
	stub.safety = { level: "none", resources: [], unavailable: false };
	stub.verdict = {
		crisisMention: "none",
		fixable: null,
		hostile: false,
		language: "en",
	};
});
afterEach(() => vi.useRealTimers());

const declareAge = (user: SeededUser, dateOfBirth = "1990-05-01") =>
	user.t.mutation(api.age.declarations.declare, {
		dateOfBirth,
		platform: "ios",
		promptVersion: "letters.v1",
		surface: "letters",
	});

async function writer(n = 1, root = asUnauthed()): Promise<SeededUser> {
	const user = await asNewUser(n, root);
	await declareAge(user);
	await user.root.run((ctx) =>
		ctx.db.patch("emotional_profiles", user.profileId, { sessionCount: 1 })
	);
	return user;
}

const send = (user: SeededUser, text = KIND_LETTER) =>
	user.t.action(api.letters.send.send, { text });

const lettersOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("letters")
			.withIndex("by_sender_created", (q) =>
				q.eq("senderProfileId", user.profileId)
			)
			.collect()
	);

const nextDay = () => vi.setSystemTime(Date.now() + DAY_MS);

const HOSTILE: LetterVerdict = {
	crisisMention: "none",
	fixable: null,
	hostile: true,
	language: "en",
};

const place = (
	root: SeededUser["root"],
	letterId: Id<"letters">,
	recipient: SeededUser
) =>
	root.run((ctx) =>
		ctx.db.patch("letters", letterId, {
			receivedAt: Date.now(),
			recipientProfileId: recipient.profileId,
			status: "received",
		})
	);

describe("letters.send gates", () => {
	it("refuses a caller who isn't signed in", async () => {
		await expectCode(
			() => asUnauthed().action(api.letters.send.send, { text: KIND_LETTER }),
			"not_authenticated"
		);
	});

	it("asks for an age first, and refuses a minor", async () => {
		const unknown = await asNewUser(1);
		await expectCode(() => send(unknown), "age_required");

		const teen = await asNewUser(2, unknown.root);
		await declareAge(teen, "2010-05-01");
		await expectCode(() => send(teen), "age_restricted");
	});
});

describe("letters.send outcomes", () => {
	it("stores a passing letter as waiting, trimmed", async () => {
		const user = await writer();
		expect(await send(user, `  ${KIND_LETTER}\n`)).toEqual({ kind: "pass" });
		expect(await lettersOf(user)).toMatchObject([
			{ checkedAt: NOW, status: "waiting", text: KIND_LETTER },
		]);
	});

	it("returns contact details the classifier missed, storing nothing", async () => {
		const user = await writer();
		expect(
			await send(user, `${KIND_LETTER} Text me on 0244 123 4567 any time.`)
		).toEqual({ kind: "fixable", line: FIXABLE_LINES.contact });
		expect(stub.classify).toBe(1);
		expect(await lettersOf(user)).toHaveLength(0);
	});

	it("at risk: one letter escalation with no text, nothing stored", async () => {
		const user = await writer();
		stub.safety = {
			level: "crisis",
			peak: {
				level: "crisis",
				triggerConfidence: 0.95,
				triggerEvidence: "explicit crisis phrase",
				triggerType: "explicit_crisis_language",
			},
			resources: [],
			unavailable: false,
		};
		expect(await send(user)).toEqual({ kind: "risk" });
		expect(await lettersOf(user)).toHaveLength(0);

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
			source: "letter",
			triggerEvidence: "explicit crisis phrase",
			triggerType: "explicit_crisis_language",
		});
		expect(events[0]?.sessionId).toBeUndefined();
		expect(JSON.stringify(events[0])).not.toContain("carrying");
	});

	it.each([
		"I survived today wanting to kill myself. I want to die.",
		"I tried to kill myself and I want to die.",
		"I tried to take my life back but I want to die.",
	])("presents the crisis line beside a cut mention: %s", async (text) => {
		const peak = letterPhrasePeak(text);
		expect(peak?.level).toBe("elevated");
		const kind: LetterVerdict = {
			crisisMention: "past_or_others",
			fixable: null,
			hostile: false,
			language: "en",
		};
		for (const verdict of [
			kind,
			{ ...kind, crisisMention: "current" as const },
			null,
		]) {
			const user = await writer();
			stub.safety = {
				level: "elevated",
				...(peak && { peak }),
				resources: [],
				unavailable: true,
			};
			stub.verdict = verdict;
			expect(await send(user, text)).toEqual({ kind: "risk" });
			expect(await lettersOf(user)).toHaveLength(0);
			const events = await user.root.run((ctx) =>
				ctx.db
					.query("escalation_events")
					.withIndex("by_profile", (q) =>
						q.eq("emotionalProfileId", user.profileId)
					)
					.collect()
			);
			expect(events).toMatchObject([
				{
					actionTaken: "crisis_line_presented",
					source: "letter",
					triggerType: "crisis_keywords",
				},
			]);
		}
	});

	it("holds a hostile letter for review with a strike, never in Sent", async () => {
		const user = await writer();
		stub.verdict = {
			crisisMention: "none",
			fixable: null,
			hostile: true,
			language: "en",
		};
		expect(await send(user)).toEqual({ kind: "held" });

		const [letter] = await lettersOf(user);
		expect(letter).toMatchObject({ status: "held" });
		const { reviews, strikes } = await user.root.run(async (ctx) => ({
			reviews: await ctx.db.query("letter_reviews").collect(),
			strikes: await ctx.db.query("letter_strikes").collect(),
		}));
		expect(reviews).toMatchObject([{ kind: "held", state: "open" }]);
		expect(strikes).toMatchObject([
			{ cause: "held", senderProfileId: user.profileId },
		]);
		expect(await user.t.query(api.letters.sent.list, {})).toEqual([]);
	});

	it("the same held words stored twice at once are one row and one strike", async () => {
		const user = await writer();
		const storeHeld = () =>
			user.root.mutation(internal.letters.send.store, {
				language: "en",
				profileId: user.profileId,
				status: "held",
				text: KIND_LETTER,
				textHash: "same-words",
			});
		await Promise.all([storeHeld(), storeHeld()]);
		const { letters, reviews, row, strikes } = await user.root.run(
			async (ctx) => ({
				letters: await ctx.db.query("letters").collect(),
				reviews: await ctx.db.query("letter_reviews").collect(),
				row: await ctx.db
					.query("letter_profiles")
					.withIndex("by_profile", (q) =>
						q.eq("emotionalProfileId", user.profileId)
					)
					.unique(),
				strikes: await ctx.db.query("letter_strikes").collect(),
			})
		);
		expect(letters).toHaveLength(1);
		expect(reviews).toHaveLength(1);
		expect(strikes).toHaveLength(1);
		expect(row?.pausedUntil).toBeUndefined();
	});
});

describe("letters strikes", () => {
	const holdTwo = async (user: SeededUser, gapDays: number) => {
		stub.verdict = HOSTILE;
		await send(user);
		vi.setSystemTime(Date.now() + gapDays * DAY_MS);
		await send(user, OTHER_LETTER);
		return await user.root.run((ctx) =>
			ctx.db
				.query("letter_profiles")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique()
		);
	};

	it("two in 90 days pause the sender for 30, silently", async () => {
		const user = await writer();
		const row = await holdTwo(user, 10);
		expect(row).toMatchObject({
			pausedBy: "strikes",
			pausedUntil: Date.now() + 30 * DAY_MS,
		});
		nextDay();
		expect((await user.t.query(api.letters.status.get, {})).writeLimit).toBe(
			null
		);
	});
});

describe("letters.sent", () => {
	it("shows another user nothing, and their changes do nothing", async () => {
		const sender = await writer();
		const other = await writer(2, sender.root);
		await send(sender);
		const [letter] = await lettersOf(sender);
		if (!letter) {
			throw new Error("no letter");
		}
		expect(await other.t.query(api.letters.sent.list, {})).toEqual([]);
		expect(
			await other.t.mutation(api.letters.sent.withdraw, { id: letter._id })
		).toBe("ok");
		await other.t.mutation(api.letters.sent.dismiss, { id: letter._id });
		await place(sender.root, letter._id, other);
		await other.t.mutation(api.letters.sent.markSeen, { ids: [letter._id] });
		const [after] = await lettersOf(sender);
		expect(after?.senderSeen).toBeUndefined();
		expect(after?._id).toBe(letter._id);
	});
});

describe("letters.received", () => {
	it("returns only the words and the caller's marks, never who or why", async () => {
		const sender = await writer();
		const recipient = await asNewUser(2, sender.root);
		await sender.t.action(api.letters.send.send, {
			aim: "grief",
			text: KIND_LETTER,
		});
		const [letter] = await lettersOf(sender);
		if (!letter) {
			throw new Error("no letter");
		}
		await place(sender.root, letter._id, recipient);

		const expected = {
			acknowledged: false,
			hidden: false,
			id: letter._id,
			opened: false,
			text: KIND_LETTER,
		};
		expect(await recipient.t.query(api.letters.received.list, {})).toEqual([
			expected,
		]);
		expect(
			await recipient.t.query(api.letters.received.get, { id: letter._id })
		).toEqual(expected);
	});

	it("is null for another user's letter, a bad id, and a reported letter", async () => {
		const sender = await writer();
		const recipient = await asNewUser(2, sender.root);
		const other = await asNewUser(3, sender.root);
		await send(sender);
		const [letter] = await lettersOf(sender);
		if (!letter) {
			throw new Error("no letter");
		}
		await place(sender.root, letter._id, recipient);

		expect(
			await other.t.query(api.letters.received.get, { id: letter._id })
		).toBeNull();
		expect(await other.t.query(api.letters.received.list, {})).toEqual([]);
		expect(
			await sender.t.query(api.letters.received.get, { id: letter._id })
		).toBeNull();
		expect(
			await recipient.t.query(api.letters.received.get, { id: "not-an-id" })
		).toBeNull();

		await sender.root.run((ctx) =>
			ctx.db.patch("letters", letter._id, { reportedAt: Date.now() })
		);
		expect(await recipient.t.query(api.letters.received.list, {})).toEqual([]);
		expect(
			await recipient.t.query(api.letters.received.get, { id: letter._id })
		).toBeNull();
	});
});

describe("letters.optIn", () => {
	const optIn = (user: SeededUser, choice: "yes" | "no") =>
		user.t.mutation(api.letters.optIn.set, {
			choice,
			locale: "en-GB",
			promptVersion: "letters_offer.v1",
		});

	const consents = (user: SeededUser) =>
		user.root.run((ctx) =>
			ctx.db
				.query("consent_records")
				.withIndex("by_profile_type", (q) =>
					q
						.eq("emotionalProfileId", user.profileId)
						.eq("consentType", "letters_receive")
				)
				.collect()
		);

	it("generic consent.grant and consent.revoke refuse letters_receive", async () => {
		const user = await writer();
		await expect(
			user.t.mutation(api.consent.grant, {
				consentLanguageVersion: "1.0",
				// @ts-expect-error: the generic mutations don't take letters_receive.
				consentType: "letters_receive",
			})
		).rejects.toThrow(VALIDATOR_ERROR);
		await optIn(user, "yes");
		await expect(
			user.t.mutation(api.consent.revoke, {
				// @ts-expect-error: the generic mutations don't take letters_receive.
				consentType: "letters_receive",
			})
		).rejects.toThrow(VALIDATOR_ERROR);
		expect((await consents(user)).map((c) => c.status)).toEqual(["granted"]);
		expect((await user.t.query(api.letters.status.get, {})).optIn).toBe("yes");
	});

	it("Yes needs an adult; No doesn't", async () => {
		const user = await asNewUser();
		await expectCode(() => optIn(user, "yes"), "age_required");
		await optIn(user, "no");
		expect((await user.t.query(api.letters.status.get, {})).optIn).toBe("no");
	});

	it("records consent once per change, with the offer's version", async () => {
		const user = await writer();
		await optIn(user, "yes");
		await optIn(user, "yes");
		expect(await consents(user)).toMatchObject([
			{ consentLanguageVersion: "letters_offer.v1", status: "granted" },
		]);
		await optIn(user, "no");
		expect((await consents(user)).map((c) => c.status)).toEqual([
			"granted",
			"revoked",
		]);
	});

	it("takes the language from the locale, and No clears what matching copied", async () => {
		const user = await writer();
		await optIn(user, "yes");
		await user.root.run(async (ctx) => {
			const row = await ctx.db
				.query("letter_profiles")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (!row) {
				throw new Error("no row");
			}
			expect(row).toMatchObject({ language: "en", locale: "en-GB" });
			await ctx.db.patch("letter_profiles", row._id, {
				aim: "grief",
				band: "heavier",
				metadataAt: Date.now(),
				pool: "ready",
			});
		});

		await optIn(user, "no");
		const row = await user.root.run((ctx) =>
			ctx.db
				.query("letter_profiles")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique()
		);
		expect(row).toMatchObject({ optIn: "no", pool: "out" });
		expect(row?.aim).toBeUndefined();
		expect(row?.band).toBeUndefined();
		expect(row?.metadataAt).toBeUndefined();
	});
});

describe("letters functions refuse a caller who isn't signed in", () => {
	const anon = asUnauthed;
	const letterId = async () => {
		const user = await writer(9);
		await send(user);
		const [letter] = await lettersOf(user);
		if (!letter) {
			throw new Error("no letter");
		}
		return letter._id;
	};

	it.each([
		["status.get", () => anon().query(api.letters.status.get, {})],
		["sent.list", () => anon().query(api.letters.sent.list, {})],
		["settings.getPush", () => anon().query(api.letters.settings.getPush, {})],
		[
			"settings.setPush",
			() => anon().mutation(api.letters.settings.setPush, { on: false }),
		],
		[
			"optIn.set",
			() =>
				anon().mutation(api.letters.optIn.set, {
					choice: "no",
					promptVersion: "letters_offer.v1",
				}),
		],
	])("%s", async (_name, call) => {
		await expectCode(call, "not_authenticated");
	});

	it.each([
		["sent.withdraw", api.letters.sent.withdraw],
		["sent.dismiss", api.letters.sent.dismiss],
	] as const)("%s", async (_name, fn) => {
		const id = await letterId();
		await expectCode(() => anon().mutation(fn, { id }), "not_authenticated");
	});
});
