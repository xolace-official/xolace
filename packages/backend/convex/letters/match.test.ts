// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { WordsVerdict } from "../ai/intake/read";
import type { LetterVerdict } from "../ai/letters/check";
import { followUpLifetimeMs } from "../lib/followUpCadence";
import {
	scheduledCalls,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { must } from "../test/must.helpers";
import { DAY_MS, FOLLOW_UP_PROBE_MAX, textHashOf } from "./rules";

interface Pushed {
	emotionalProfileId: Id<"emotional_profiles">;
	notification: { title: string; body?: string; data: Record<string, unknown> };
}

interface Captured {
	distinctId: string;
	event: string;
	properties?: Record<string, unknown>;
}

const stub = vi.hoisted(() => ({
	events: [] as Captured[],
	pushes: [] as Pushed[],
	safety: { level: "none", resources: [], unavailable: false } as WordsVerdict,
	verdict: {
		crisisMention: "none",
		fixable: null,
		hostile: false,
		language: "en",
	} as LetterVerdict | null,
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, event: Captured) => {
			stub.events.push(event);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => ({ ok: true })),
}));
vi.mock("../ai/letters/run", () => ({
	classifyLetter: async () => null,
	letterCheckDeps: {
		classify: async () => stub.verdict,
		safety: async () => stub.safety,
	},
}));
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: (_ctx: unknown, args: Pushed) => {
		stub.pushes.push(args);
		return Promise.resolve(1);
	},
}));

const NOW = Date.UTC(2026, 10, 19, 12);
const HOUR_MS = 60 * 60 * 1000;

const KIND_LETTER =
	"I don't know what you're carrying tonight, but the night ends. Be gentle with yourself.";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	stub.pushes = [];
	stub.events = [];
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

async function adult(n: number, root: SeededUser["root"]): Promise<SeededUser> {
	const user = await asNewUser(n, root);
	await declareAge(user);
	await user.root.run((ctx) =>
		ctx.db.patch("emotional_profiles", user.profileId, { sessionCount: 1 })
	);
	return user;
}

async function session(
	user: SeededUser,
	metadata: Partial<Doc<"emotional_metadata">> = {},
	sessionOverrides: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(
		user.root,
		user.profileId,
		sessionOverrides
	);
	await seedMetadata(user.root, sessionId, user.profileId, {
		intensity: 7,
		primaryEmotion: "loneliness",
		thematicTags: ["isolation"],
		...metadata,
	});
	return sessionId;
}

const optIn = (user: SeededUser) =>
	user.t.mutation(api.letters.optIn.set, {
		choice: "yes",
		locale: "en-GB",
		promptVersion: "letters.offer.v1",
	});

async function recipient(
	n: number,
	root: SeededUser["root"],
	metadata: Partial<Doc<"emotional_metadata">> = {}
): Promise<SeededUser> {
	const user = await adult(n, root);
	await session(user, metadata);
	await optIn(user);
	return user;
}

const rowOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("letter_profiles")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique()
	);

function expectOut(row: Doc<"letter_profiles"> | null) {
	expect(row?.pool).toBe("out");
	expect(row?.aim).toBeUndefined();
	expect(row?.band).toBeUndefined();
}

const refresh = (user: SeededUser) =>
	user.root.mutation(internal.letters.pool.refresh, {
		emotionalProfileId: user.profileId,
	});

const waitingLetter = (
	sender: SeededUser,
	extra: Partial<Doc<"letters">> = {},
	checkedAgoMs = 0
) =>
	sender.root.run((ctx) =>
		ctx.db.insert("letters", {
			checkedAt: Date.now() - checkedAgoMs,
			createdAt: Date.now() - checkedAgoMs,
			language: "en",
			senderProfileId: sender.profileId,
			status: "waiting",
			text: KIND_LETTER,
			...extra,
		})
	);

const place = (root: SeededUser["root"], letterId: Id<"letters">) =>
	root.mutation(internal.letters.match.place, { letterId });

const letter = (root: SeededUser["root"], id: Id<"letters">) =>
	root.run((ctx) => ctx.db.get("letters", id));

const setNotifications = (
	user: SeededUser,
	patch: Partial<Doc<"preferences">["notifications"]>
) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!prefs) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			notifications: { ...prefs.notifications, ...patch },
		});
	});

const openFollowUp = (
	user: SeededUser,
	sessionId: Id<"sessions">,
	card: Pick<Doc<"follow_up_cards">, "escalationDerived" | "tier"> &
		Partial<Pick<Doc<"follow_up_cards">, "status">>
) =>
	user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "still here",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			sessionId,
			status: "ready",
			workflowId: "wf1" as WorkflowId,
			...card,
		})
	);

describe("letters.pool", () => {
	it("puts an adult with a fresh session who said Yes in the pool", async () => {
		const root = asUnauthed();
		const user = await recipient(1, root);
		const row = await rowOf(user);
		expect(row).toMatchObject({
			aim: "loneliness",
			band: "heavier",
			language: "en",
			pool: "ready",
			poolCheckAt: NOW + 14 * DAY_MS,
		});
	});

	it.each([
		["an elevated session", { safeguardLevel: "elevated" as const }],
		["a crisis session", { safeguardLevel: "crisis" as const }],
		["a trauma theme", { thematicTags: ["trauma"] }],
		["a body-image theme", { thematicTags: ["Body-Image"] }],
		["an abuse theme", { thematicTags: ["abuse"] }],
		["a neglect theme", { thematicTags: ["neglect"] }],
	])("keeps someone out after %s", async (_name, metadata) => {
		const user = await recipient(1, asUnauthed(), metadata);
		expectOut(await rowOf(user));
	});

	it("keeps out anyone who isn't a confirmed adult", async () => {
		const root = asUnauthed();
		const user = await recipient(1, root);
		await root.run(async (ctx) => {
			const declaration = await ctx.db
				.query("age_declarations")
				.withIndex("by_user_declared", (q) => q.eq("userId", user.userId))
				.first();
			await ctx.db.patch(
				"age_declarations",
				must(declaration, "the age declaration")._id,
				{
					dateOfBirth: "2012-01-01",
				}
			);
		});
		await refresh(user);
		expect((await rowOf(user))?.pool).toBe("out");
	});

	it("keeps out a deleted account and a wipe in progress", async () => {
		const root = asUnauthed();
		const deleted = await recipient(1, root);
		await root.run((ctx) =>
			ctx.db.patch("users", deleted.userId, { accountStatus: "deleted" })
		);
		await refresh(deleted);
		expect((await rowOf(deleted))?.pool).toBe("out");

		const wiping = await recipient(2, root);
		await root.run((ctx) =>
			ctx.db.patch("emotional_profiles", wiping.profileId, {
				dataWipeInProgress: true,
			})
		);
		await refresh(wiping);
		expect((await rowOf(wiping))?.pool).toBe("out");
	});
});

describe("letters.match.place", () => {
	it("gives a waiting letter to a ready recipient and tells both", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const reader = await recipient(2, root);
		const id = await waitingLetter(sender);

		expect(await place(root, id)).toBe(true);
		expect(await letter(root, id)).toMatchObject({
			receivedAt: NOW,
			recipientProfileId: reader.profileId,
			status: "received",
		});
		expect(await rowOf(reader)).toMatchObject({
			lastReceivedAt: NOW,
			pool: "out",
			unopenedLetterId: id,
		});
		const pushes = (await scheduledCalls(root)).filter((c) =>
			c.name.endsWith("letters/push:send")
		);
		expect(pushes.map((c) => c.args)).toEqual([
			{ letterId: id, to: reader.profileId, type: "letter_for_you" },
			{ letterId: id, to: sender.profileId, type: "letter_received" },
		]);
	});

	it("never places a letter with its own sender", async () => {
		const root = asUnauthed();
		const both = await recipient(1, root);
		expect(await place(root, await waitingLetter(both))).toBe(false);
	});

	it("never places an unchecked or held letter", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		await recipient(2, root);
		for (const status of ["unchecked", "held"] as const) {
			const id = await waitingLetter(sender, { checkedAt: undefined, status });
			expect(await place(root, id)).toBe(false);
			expect((await letter(root, id))?.status).toBe(status);
		}
	});

	it("skips a recipient who blocked this sender", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const reader = await recipient(2, root);
		await root.run((ctx) =>
			ctx.db.insert("letter_blocks", {
				cause: "hide",
				createdAt: NOW,
				recipientProfileId: reader.profileId,
				senderProfileId: sender.profileId,
			})
		);
		expect(await place(root, await waitingLetter(sender))).toBe(false);
	});

	it("a hide after the sender's wipe still keeps them from this recipient", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const reader = await recipient(2, root);
		const first = await waitingLetter(sender);
		expect(await place(root, first)).toBe(true);

		await root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: sender.profileId,
		});
		expect((await letter(root, first))?.senderProfileId).toBeUndefined();
		expect(
			JSON.stringify(await reader.t.query(api.letters.received.list, {}))
		).not.toContain(sender.profileId);
		await reader.t.mutation(api.letters.received.hide, { id: first });

		vi.setSystemTime(NOW + 8 * DAY_MS);
		await refresh(reader);
		expect((await rowOf(reader))?.pool).toBe("ready");
		expect(await place(root, await waitingLetter(sender))).toBe(false);
		const other = await adult(3, root);
		expect(await place(root, await waitingLetter(other))).toBe(true);
	});

	it.each([
		[
			"an acute follow-up",
			{ escalationDerived: false, tier: "acute" as const },
		],
		[
			"an escalation-derived follow-up",
			{ escalationDerived: true, tier: "elevated" as const },
		],
	])("skips a recipient with %s open", async (_name, card) => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const reader = await recipient(2, root);
		const sessionId = await seedSession(root, reader.profileId);
		await openFollowUp(reader, sessionId, card);
		expect(await place(root, await waitingLetter(sender))).toBe(false);
		expect(await rowOf(reader)).toMatchObject({
			pool: "out",
			poolCheckAt: NOW + HOUR_MS,
		});
		await refresh(reader);
		expect((await rowOf(reader))?.pool).toBe("out");
	});

	it("never places with an account deleted since its last refresh", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const leaving = await recipient(2, root);
		await root.run((ctx) =>
			ctx.db.patch("users", leaving.userId, {
				accountStatus: "deleted",
			})
		);
		expect((await rowOf(leaving))?.pool).toBe("ready");
		expect(await place(root, await waitingLetter(sender))).toBe(false);
		expectOut(await rowOf(leaving));
		expect(stub.pushes).toEqual([]);
	});

	it.each([
		[
			"an acute follow-up",
			{ escalationDerived: false, tier: "acute" as const },
		],
		[
			"an escalation-derived follow-up",
			{ escalationDerived: true, tier: "elevated" as const },
		],
	])(
		"lets a superseded, unanswered %s go after the escalation hold",
		async (_name, card) => {
			const root = asUnauthed();
			const sender = await adult(1, root);
			const reader = await recipient(2, root);
			const sessionId = await seedSession(root, reader.profileId);
			await openFollowUp(reader, sessionId, { ...card, status: "superseded" });
			const id = await waitingLetter(sender);
			expect(await place(root, id)).toBe(false);
			const holdMs = Math.min(followUpLifetimeMs(card.tier), 72 * HOUR_MS);
			vi.setSystemTime(NOW + holdMs - 1);
			await root.mutation(internal.letters.sweep.refreshDue, {});
			expect(await place(root, id)).toBe(false);
			vi.setSystemTime(NOW + holdMs - 1 + HOUR_MS);
			await root.mutation(internal.letters.sweep.refreshDue, {});
			expect(await place(root, id)).toBe(true);
			expect((await letter(root, id))?.recipientProfileId).toBe(
				reader.profileId
			);
		}
	);

	it("keeps skipping while a hard follow-up is still showing, past 72 hours", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const reader = await recipient(2, root);
		const sessionId = await seedSession(root, reader.profileId);
		await openFollowUp(reader, sessionId, {
			escalationDerived: false,
			status: "shown",
			tier: "acute",
		});
		vi.setSystemTime(NOW + 72 * HOUR_MS + 1);
		expect(await place(root, await waitingLetter(sender))).toBe(false);
	});

	it("finds an escalation-derived follow-up under more cards than the probe reads", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const reader = await recipient(2, root);
		const sessionId = await seedSession(root, reader.profileId);
		await openFollowUp(reader, sessionId, {
			escalationDerived: true,
			tier: "elevated",
		});
		for (let i = 0; i < FOLLOW_UP_PROBE_MAX + 5; i++) {
			vi.advanceTimersByTime(1);
			await openFollowUp(reader, sessionId, {
				escalationDerived: false,
				tier: "standard",
			});
		}
		expect(await place(root, await waitingLetter(sender))).toBe(false);
	});

	it("never places a paused sender's letters, silently", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		await recipient(2, root);
		await root.run(async (ctx) => {
			await ctx.db.insert("letter_profiles", {
				emotionalProfileId: sender.profileId,
				lastReceivedAt: 0,
				pausedBy: "strikes",
				pausedUntil: NOW + DAY_MS,
				pool: "out",
				tiebreak: 0.5,
			});
		});
		const id = await waitingLetter(sender);
		expect(await place(root, id)).toBe(false);
		expect((await letter(root, id))?.status).toBe("waiting");
	});
});

describe("letters.push.send", () => {
	async function placed() {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const reader = await recipient(2, root);
		const id = await waitingLetter(sender);
		await place(root, id);
		for (const user of [sender, reader]) {
			await setNotifications(user, { enabled: true });
		}
		return { id, reader, root, sender };
	}

	const push = (
		root: SeededUser["root"],
		letterId: Id<"letters">,
		to: SeededUser,
		type: "letter_for_you" | "letter_received" | "letter_acknowledged"
	) =>
		root.mutation(internal.letters.push.send, {
			letterId,
			to: to.profileId,
			type,
		});

	it("sends ids only, never the words", async () => {
		const { id, reader, root, sender } = await placed();
		await push(root, id, reader, "letter_for_you");
		await push(root, id, sender, "letter_received");
		expect(stub.pushes).toMatchObject([
			{
				emotionalProfileId: reader.profileId,
				notification: {
					data: { letterId: id, type: "letter_for_you" },
					title: "Someone wrote you a letter",
				},
			},
			{
				emotionalProfileId: sender.profileId,
				notification: {
					body: "Xolace placed it with someone it fits.",
					data: { type: "letter_received" },
					title: "One of your letters was received",
				},
			},
		]);
		expect(JSON.stringify(stub.pushes)).not.toContain("carrying");
	});

	it("drops itself once it no longer applies", async () => {
		const { id, reader, root, sender } = await placed();
		await root.run((ctx) => ctx.db.patch("letters", id, { openedAt: NOW }));
		await push(root, id, reader, "letter_for_you");
		await push(root, id, sender, "letter_acknowledged");
		await push(root, id, reader, "letter_received");
		await root.run((ctx) =>
			ctx.db.patch("letters", id, { acknowledgedAt: NOW, reportedAt: NOW })
		);
		await push(root, id, sender, "letter_acknowledged");
		expect(stub.pushes).toEqual([]);
	});

	it("doesn't push a deleted account", async () => {
		const { id, root, sender } = await placed();
		await root.run((ctx) =>
			ctx.db.patch("users", sender.userId, { accountStatus: "deleted" })
		);
		await push(root, id, sender, "letter_received");
		expect(stub.pushes).toEqual([]);
	});
});

describe("letters.check.recheck", () => {
	async function unchecked() {
		const root = asUnauthed();
		const sender = await adult(1, root);
		stub.safety = { level: "none", resources: [], unavailable: true };
		await sender.t.action(api.letters.send.send, { text: KIND_LETTER });
		const [row] = await root.run((ctx) => ctx.db.query("letters").collect());
		stub.safety = { level: "none", resources: [], unavailable: false };
		return { id: must(row, "the letter")._id, root, sender };
	}
	const recheck = (root: SeededUser["root"], letterId: Id<"letters">) =>
		root.action(internal.letters.check.recheck, { letterId });

	it("a late pass makes it waiting, and it tries the pool", async () => {
		const { id, root } = await unchecked();
		await recheck(root, id);
		expect(await letter(root, id)).toMatchObject({
			checkedAt: NOW,
			status: "waiting",
		});
		expect(
			(await scheduledCalls(root)).some(
				(c) => c.name.endsWith("letters/match:place") && c.args.letterId === id
			)
		).toBe(true);
	});

	it("a late risk writes the escalation and deletes the letter", async () => {
		const { id, root, sender } = await unchecked();
		stub.safety = { level: "crisis", resources: [], unavailable: false };
		await recheck(root, id);
		expect(await letter(root, id)).toBeNull();
		const events = await root.run((ctx) =>
			ctx.db.query("escalation_events").collect()
		);
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			emotionalProfileId: sender.profileId,
			source: "letter",
		});
		expect(JSON.stringify(events)).not.toContain("carrying");
	});

	it("a later elevated risk never lowers a crisis still to be shown", async () => {
		const { id, root, sender } = await unchecked();
		stub.safety = { level: "crisis", resources: [], unavailable: false };
		await recheck(root, id);
		const second = await root.run((ctx) =>
			ctx.db.insert("letters", {
				createdAt: NOW,
				language: "en",
				senderProfileId: sender.profileId,
				status: "unchecked",
				text: KIND_LETTER,
			})
		);
		stub.safety = { level: "elevated", resources: [], unavailable: false };
		await recheck(root, second);
		expect((await sender.t.query(api.letters.status.get, {})).lateRisk).toBe(
			"crisis"
		);
	});

	it("clears a late risk only up to the level the client showed", async () => {
		const { id, root, sender } = await unchecked();
		stub.safety = { level: "crisis", resources: [], unavailable: false };
		await recheck(root, id);
		const lateRisk = async () =>
			(await sender.t.query(api.letters.status.get, {})).lateRisk;
		await sender.t.mutation(api.letters.status.lateRiskShown, {
			shown: "elevated",
		});
		expect(await lateRisk()).toBe("crisis");
		await sender.t.mutation(api.letters.status.lateRiskShown, {});
		expect(await lateRisk()).toBe("crisis");
		await sender.t.mutation(api.letters.status.lateRiskShown, {
			shown: "crisis",
		});
		expect(await lateRisk()).toBeNull();
	});

	it("refuses lateRiskShown without a signed-in user", async () => {
		await expect(
			asUnauthed().mutation(api.letters.status.lateRiskShown, {
				shown: "crisis",
			})
		).rejects.toThrow();
	});

	it("a late hostile verdict holds it, with a review and a strike", async () => {
		const { id, root } = await unchecked();
		stub.verdict = {
			crisisMention: "none",
			fixable: null,
			hostile: true,
			language: "en",
		};
		await recheck(root, id);
		expect((await letter(root, id))?.status).toBe("held");
		const [reviews, strikes] = await root.run(async (ctx) => [
			await ctx.db.query("letter_reviews").collect(),
			await ctx.db.query("letter_strikes").collect(),
		]);
		expect(reviews).toHaveLength(1);
		expect(strikes).toHaveLength(1);
	});

	it("a late hold of words already held deletes the late copy: one review, one strike", async () => {
		const { id, root, sender } = await unchecked();
		const first = await root.run(
			async (ctx) =>
				await ctx.db.insert("letters", {
					createdAt: NOW,
					language: "en",
					senderProfileId: sender.profileId,
					status: "held",
					text: KIND_LETTER,
					textHash: await textHashOf(KIND_LETTER),
				})
		);
		stub.verdict = {
			crisisMention: "none",
			fixable: null,
			hostile: true,
			language: "en",
		};
		await recheck(root, id);
		expect(await letter(root, id)).toBeNull();
		expect((await letter(root, first))?.status).toBe("held");
		const [reviews, strikes] = await root.run(async (ctx) => [
			await ctx.db.query("letter_reviews").collect(),
			await ctx.db.query("letter_strikes").collect(),
		]);
		expect(reviews).toHaveLength(0);
		expect(strikes).toHaveLength(0);
		expect(await sender.t.query(api.letters.sent.list, {})).toEqual([]);
	});
});

describe("letters.sweep", () => {
	it("two sweeps at once place each letter once", async () => {
		const root = asUnauthed();
		const sender = await adult(1, root);
		const second = await adult(3, root);
		await recipient(2, root);
		await recipient(4, root);
		const a = await waitingLetter(sender, {}, 2 * HOUR_MS);
		const b = await waitingLetter(second, {}, HOUR_MS);

		await root.mutation(internal.letters.sweep.run, {});
		await root.mutation(internal.letters.sweep.run, {});
		await root.finishAllScheduledFunctions(vi.runAllTimers);

		const placed = await root.run((ctx) =>
			ctx.db
				.query("letter_profiles")
				.collect()
				.then((rows) => rows.map((r) => r.unopenedLetterId).filter(Boolean))
		);
		expect(placed.sort()).toEqual([a, b].sort());
	});
});
