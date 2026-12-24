// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { releaseKitsForDeletion } from "../kits/erasure";
import { install, keyOf } from "../kits/offers.helpers";
import {
	add,
	addByLink,
	admin,
	listed,
	made,
	NOW,
	removeCopy,
	setUp,
} from "../kits/review.helpers";
import type { WatchKind } from "../kits/validators";
import { flagCrisis, type SaidOfCrisis } from "../kits/watch";
import { WEEK_MS, weekStartUtc } from "../lib/cohortCard";
import { expectCode, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";

/** Admin's Watch (#1255): what's flagged for the team, and what a row never says. */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: { capture: () => Promise.resolve() },
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	let n = 0;
	class WorkflowManager extends real.WorkflowManager {
		start = () => {
			n += 1;
			return Promise.resolve(`wf_watch_${n}` as never);
		};
		cancel = () => Promise.resolve();
	}
	return { ...real, WorkflowManager };
});
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: () =>
				Promise.resolve({
					content: [{ text: '{"flagged": []}', type: "text" }],
					id: crypto.randomUUID(),
					usage: { input_tokens: 500, output_tokens: 20 },
				}),
		},
	}),
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: () => Promise.resolve({ kind: "pass" }),
}));

beforeEach(() => {
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	vi.stubEnv("KIT_REPORT_SECRET", "report-secret-for-tests");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const watch = async (
	u: SeededUser,
	kind: WatchKind,
	{ n, now = Date.now() }: { n?: number; now?: number } = {}
) =>
	(
		await admin(u, n).query(api.admin.kitWatch.list, {
			kind,
			now,
			paginationOpts: { cursor: null, numItems: 50 },
		})
	).page;

/** The crisis rows as they're shown once this week has ended. */
async function crises(u: SeededUser, n?: number) {
	const now = Date.now();
	vi.setSystemTime(weekStartUtc(now) + WEEK_MS);
	const rows = await watch(u, "crisis", { n });
	vi.setSystemTime(now);
	return rows;
}

const copyOf = async (u: SeededUser, kitId: Id<"kits">) => {
	const copy = await u.root.run((ctx) =>
		ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_kitId", (q) =>
				q.eq("emotionalProfileId", u.profileId).eq("kitId", kitId)
			)
			.unique()
	);
	if (!copy) {
		throw new Error("no copy");
	}
	return copy;
};

/** Answers a check-in about an item of their copy "Felt worse after", and counts it. */
async function feltWorse(u: SeededUser, kitId: Id<"kits">, item = 0) {
	const { items } = await copyOf(u, kitId);
	const cardId = await u.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			anchorItemId: items[item]?.toolId,
			anchorKind: "tool",
			anchorQuestion: "Did it help?",
			cardText: "How is it sitting with you?",
			createdAt: Date.now(),
			emotionalProfileId: u.profileId,
			escalationDerived: false,
			status: "ready",
			tier: "standard",
			workflowId: "wf1" as WorkflowId,
		})
	);
	await u.t.mutation(api.followUps.resolveCard, {
		anchorAnswer: "heavier",
		cardId,
		response: "still_here",
	});
	vi.advanceTimersByTime(1);
	await u.root.finishInProgressScheduledFunctions();
}

/** Three people besides its maker, each with a copy. */
async function threeWithIt(maker: SeededUser, kitId: Id<"kits">) {
	const people: SeededUser[] = [];
	for (const n of [3, 4, 5]) {
		const u = await asNewUser(n, maker.root);
		await add(u, kitId);
		people.push(u);
	}
	return people;
}

describe("who may read it", () => {
	it("staff alone", async () => {
		const { maker } = await setUp();
		const args = {
			kind: "crisis" as const,
			now: NOW,
			paginationOpts: { cursor: null, numItems: 50 },
		};
		await expectCode(
			() => maker.t.query(api.admin.kitWatch.list, args),
			"forbidden"
		);
		await expectCode(
			() => maker.root.query(api.admin.kitWatch.list, args),
			"not_authenticated"
		);
		expect(await watch(maker, "crisis")).toEqual([]);
	});
});

describe("an item people felt worse after", () => {
	it("is flagged at the third person, once, and the kit stays on the shelf", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		const [a, b, c] = await threeWithIt(maker, kitId);
		if (!(a && b && c)) {
			throw new Error("three people");
		}
		await feltWorse(a, kitId);
		await feltWorse(a, kitId);
		await feltWorse(b, kitId);
		await feltWorse(c, kitId, 1);
		expect(await watch(maker, "heavier")).toEqual([]);

		await feltWorse(c, kitId);
		const row = {
			day: Date.UTC(2026, 11, 20),
			item: "Walk",
			kind: "heavier",
			kitId,
			name: "Exam night",
			people: 3,
			shelf: "listed",
		};
		expect(await watch(maker, "heavier")).toEqual([row]);

		const fourth = await asNewUser(6, maker.root);
		await add(fourth, kitId);
		await feltWorse(fourth, kitId);
		expect(await watch(maker, "heavier")).toEqual([{ ...row, people: 4 }]);
	});
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The Monday of the week `NOW`, a Sunday, is in. */
const WEEK = Date.UTC(2026, 11, 14);

/** Someone shown an item of a team kit on a session's solo path, now. */
async function offered(u: SeededUser, session: Partial<Doc<"sessions">> = {}) {
	const copy = await install(u);
	const sessionId = await seedSession(u.root, u.profileId, {
		createdAt: Date.now(),
		state: "completed",
		...session,
	});
	await offerOn(u, copy, sessionId);
	return { copy, sessionId };
}

async function offerOn(
	u: SeededUser,
	copy: Doc<"kit_installs">,
	sessionId: Id<"sessions">,
	item = 0
) {
	expect(
		await u.t.mutation(api.kits.experimentCard.shown, {
			from: { moment: "solo_path", sessionId },
			installId: copy._id,
			itemKey: keyOf(copy, item),
		})
	).toBe(true);
}

/** A crisis as the safeguard records it: in a session, or from Telegram without one. */
const crisis = (u: SeededUser, sessionId?: Id<"sessions">) =>
	u.root.mutation(internal.escalation.events.create, {
		actionTaken: "crisis_line_presented",
		emotionalProfileId: u.profileId,
		resourcesPresented: [],
		source: sessionId ? "session" : "telegram",
		triggerConfidence: 0.9,
		triggerEvidence: "their own words",
		triggerType: "explicit_crisis_language",
		...(sessionId ? { sessionId } : {}),
	});

/** The daily sweep, every batch of it. */
async function sweep(u: SeededUser) {
	await u.root.mutation(internal.kits.watchCrises.sweep, {});
	for (let batch = 0; batch < 5; batch += 1) {
		vi.advanceTimersByTime(1);
		await u.root.finishInProgressScheduledFunctions();
	}
}

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe("a crisis near a stress experiment", () => {
	it("shows the kit, the item, the moment, a band of time and the week, and nothing else", async () => {
		const u = await asNewUser();
		const { copy, sessionId } = await offered(u);
		wait(2 * HOUR);
		const eventId = await crisis(u);
		expect(await crises(u)).toEqual([]);

		await sweep(u);
		const rows = await crises(u);
		expect(rows).toEqual([
			{
				cases: 1,
				crisisFirst: false,
				gap: "under_6h",
				item: "Ten minutes away",
				kind: "crisis",
				kitId: copy.kitId,
				moment: "solo_path",
				name: "Exam night, sorted",
				week: WEEK,
			},
		]);
		const kept = await u.root.run((ctx) =>
			ctx.db.query("kit_watch_flags").collect()
		);
		for (const id of [u.profileId, u.userId, sessionId, eventId, copy._id]) {
			expect(JSON.stringify([rows, kept])).not.toContain(id);
		}
	});

	it("is flagged once, however often the sweep runs, and people it came out the same for share a row", async () => {
		const u = await asNewUser();
		const { copy } = await offered(u);
		const other = await asNewUser(2, u.root);
		await other.t.mutation(api.kits.install.add, {
			kitId: copy.kitId,
			source: "shelf",
		});
		await offerOn(
			other,
			await copyOf(other, copy.kitId),
			await seedSession(u.root, other.profileId, { createdAt: Date.now() })
		);
		wait(HOUR);
		await crisis(u);
		await sweep(u);
		await sweep(u);
		expect(await crises(u)).toMatchObject([{ cases: 1 }]);

		wait(HOUR);
		await crisis(other);
		await sweep(u);
		expect(await crises(u)).toMatchObject([{ cases: 2 }]);
	});

	type Offer = NonNullable<Doc<"follow_up_cards">["stressExperiment"]>;
	const changeOffer = (u: SeededUser, change: Partial<Offer>) =>
		u.root.run(async (ctx) => {
			const card = await ctx.db
				.query("follow_up_cards")
				.withIndex("by_profile_created", (q) =>
					q.eq("emotionalProfileId", u.profileId)
				)
				.first();
			if (!card?.stressExperiment) {
				throw new Error("no offer");
			}
			await ctx.db.patch("follow_up_cards", card._id, {
				stressExperiment: { ...card.stressExperiment, ...change },
			});
		});

	it.each<[string, (u: SeededUser, copy: Doc<"kit_installs">) => unknown]>([
		["item", (u, copy) => changeOffer(u, { itemKey: keyOf(copy, 1) })],
		["moment", (u) => changeOffer(u, { moment: "event_check_in" })],
		["time between", (u) => changeOffer(u, { offeredAt: NOW - 9 * HOUR })],
		["order", (u) => changeOffer(u, { offeredAt: NOW + 2 * HOUR })],
	])("gets a row of its own when the %s differs", async (_what, change) => {
		const u = await asNewUser();
		const { copy } = await offered(u);
		const other = await asNewUser(2, u.root);
		await other.t.mutation(api.kits.install.add, {
			kitId: copy.kitId,
			source: "shelf",
		});
		const theirs = await copyOf(other, copy.kitId);
		await offerOn(
			other,
			theirs,
			await seedSession(u.root, other.profileId, { createdAt: Date.now() })
		);
		await change(other, theirs);
		wait(HOUR);
		await crisis(u);
		await crisis(other);
		await sweep(u);
		expect(await crises(u)).toMatchObject([{ cases: 1 }, { cases: 1 }]);
	});

	it("goes by the crisis nearest the offer", async () => {
		const u = await asNewUser();
		await offered(u);
		for (const after of [HOUR, 9 * HOUR]) {
			wait(after);
			await crisis(
				u,
				await seedSession(u.root, u.profileId, { createdAt: Date.now() })
			);
		}
		await sweep(u);
		expect(await crises(u)).toMatchObject([{ cases: 1, gap: "under_6h" }]);
	});

	it("goes by when a session's crisis was, not when the session began", async () => {
		const u = await asNewUser();
		await offered(u);
		wait(HOUR);
		const later = await seedSession(u.root, u.profileId, {
			createdAt: Date.now(),
			safeguardLevel: "crisis",
		});
		wait(30 * HOUR);
		await crisis(u, later);
		await sweep(u);
		expect(await crises(u)).toEqual([]);
	});

	it("says when the crisis came first in the session it was offered on", async () => {
		const u = await asNewUser();
		const { sessionId } = await offered(u);
		const eventId = await crisis(u, sessionId);
		await u.root.run((ctx) =>
			ctx.db.patch("escalation_events", eventId, { createdAt: NOW - HOUR })
		);
		await sweep(u);
		expect(await crises(u)).toMatchObject([
			{ crisisFirst: true, gap: "same_session" },
		]);
	});

	it("long after, finds the offer of the crisis's own session among others", async () => {
		const u = await asNewUser();
		const first = await seedSession(u.root, u.profileId, { createdAt: NOW });
		const { copy, sessionId: second } = await offered(u);
		await u.t.mutation(api.kits.experimentCard.dismiss, {
			from: { moment: "solo_path", sessionId: second },
		});
		wait(HOUR);
		await offerOn(u, copy, first, 1);
		wait(10 * DAY);
		await crisis(u, first);
		await sweep(u);
		expect(await crises(u)).toMatchObject([
			{ gap: "same_session", item: "Cold water" },
		]);
	});

	it("goes through every offer and every crisis, however many", async () => {
		const u = await asNewUser();
		const { sessionId } = await offered(u);
		wait(10 * DAY);
		const other = await asNewUser(2, u.root);
		const copy = await install(other, undefined, "Another kit");
		await u.root.run(async (ctx) => {
			for (let i = 0; i < 60; i += 1) {
				await ctx.db.insert("follow_up_cards", {
					cardText: "",
					createdAt: Date.now(),
					emotionalProfileId: u.profileId,
					escalationDerived: false,
					status: "expired",
					stressExperiment: {
						moment: "solo_path",
						offeredAt: Date.now() - HOUR,
					},
					tier: "standard",
				});
				await ctx.db.insert("escalation_events", {
					actionTaken: "resources_shown",
					createdAt: Date.now(),
					resourcesPresented: [],
					reviewedByHuman: false,
					triggerConfidence: 1,
					triggerEvidence: "",
					triggerType: "crisis_keywords",
				});
			}
		});
		await offerOn(
			other,
			copy,
			await seedSession(u.root, other.profileId, { createdAt: Date.now() })
		);
		await crisis(other);
		await crisis(u, sessionId);
		await sweep(u);
		expect(await crises(u)).toHaveLength(2);
	});

	it.each([
		["at 24 hours after", 24 * HOUR, [{ gap: "6_to_24h" }]],
		["past 24 hours after", 24 * HOUR + 1, []],
	])("counts up to 24 hours: %s", async (_when, after, rows) => {
		const u = await asNewUser();
		await offered(u);
		wait(after);
		await crisis(u);
		await sweep(u);
		expect(await crises(u)).toMatchObject(rows);
	});

	it.each([
		["at 24 hours before", 24 * HOUR, [{ crisisFirst: true, gap: "6_to_24h" }]],
		["past 24 hours before", 24 * HOUR + 1, []],
	])("says when the crisis came first: %s", async (_when, before, rows) => {
		const u = await asNewUser();
		await offered(u);
		const eventId = await crisis(u);
		await u.root.run((ctx) =>
			ctx.db.patch("escalation_events", eventId, {
				createdAt: Date.now() - before,
			})
		);
		await sweep(u);
		expect(await crises(u)).toMatchObject(rows);
	});

	it("in the same session counts however long after", async () => {
		const u = await asNewUser();
		const { sessionId } = await offered(u);
		wait(10 * DAY);
		await crisis(u, sessionId);
		await sweep(u);
		expect(await crises(u)).toMatchObject([
			{ cases: 1, crisisFirst: false, gap: "same_session" },
		]);
	});

	it("in another session doesn't, that long after", async () => {
		const u = await asNewUser();
		await offered(u);
		wait(10 * DAY);
		await crisis(
			u,
			await seedSession(u.root, u.profileId, { createdAt: Date.now() })
		);
		await sweep(u);
		expect(await crises(u)).toEqual([]);
	});

	it.each([
		["elevated", { safeguardLevel: "elevated" as const }, 1],
		["crisis", { safeguardLevel: "crisis" as const }, 1],
		["gentle", { safeguardLevel: "gentle" as const }, 0],
	])(
		"reads a session's level where no event was raised: %s",
		async (_level, fields, rows) => {
			const u = await asNewUser();
			await offered(u);
			wait(HOUR);
			await seedSession(u.root, u.profileId, {
				createdAt: Date.now(),
				...fields,
			});
			await sweep(u);
			expect(await crises(u)).toHaveLength(rows);
		}
	);

	it("reads the level of the session it was offered on", async () => {
		const u = await asNewUser();
		const { sessionId } = await offered(u);
		await u.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, { safeguardLevel: "crisis" })
		);
		await sweep(u);
		expect(await crises(u)).toMatchObject([{ gap: "same_session" }]);
	});

	it.each([
		[HOUR, [{ crisisFirst: false, gap: "under_6h" }]],
		[25 * HOUR, []],
	])(
		"reads a Telegram crisis that repeated one, which adds no event: %i ms on",
		async (after, rows) => {
			const u = await asNewUser();
			await offered(u);
			wait(after);
			await u.root.run((ctx) =>
				ctx.db.patch("emotional_profiles", u.profileId, {
					lastTelegramCrisisAt: Date.now(),
				})
			);
			await sweep(u);
			expect(await crises(u)).toMatchObject(rows);
		}
	);

	it("never says anything of a kit's own maker, nor shows its maker someone else's", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		for (const u of [maker, other]) {
			await offerOn(
				u,
				await copyOf(u, kitId),
				await seedSession(u.root, u.profileId, { createdAt: Date.now() })
			);
		}
		wait(HOUR);
		await crisis(maker);
		await sweep(maker);
		expect(await crises(maker)).toEqual([]);

		await crisis(other);
		await sweep(maker);
		expect(await crises(maker)).toHaveLength(1);
		expect(await crises(maker, 1)).toEqual([]);
	});

	it.each<[string, (u: SeededUser, copy: Doc<"kit_installs">) => unknown]>([
		["the kit", (u, copy) => removeCopy(u, copy.kitId)],
		[
			"the item",
			(u, copy) =>
				u.t.mutation(api.kits.install.removeItem, {
					installId: copy._id,
					itemKey: keyOf(copy),
				}),
		],
	])(
		"is still flagged that night when they removed %s after it, once",
		async (_what, remove) => {
			const u = await asNewUser();
			const { copy } = await offered(u);
			wait(HOUR);
			await crisis(u);
			await remove(u, copy);
			vi.advanceTimersByTime(1);
			await u.root.finishInProgressScheduledFunctions();
			// Not as they did it: PostHog has when that was.
			expect(await crises(u)).toEqual([]);

			vi.advanceTimersByTime(12 * HOUR);
			await u.root.finishInProgressScheduledFunctions();
			await sweep(u);
			expect(await crises(u)).toMatchObject([
				{ cases: 1, gap: "under_6h", item: "Ten minutes away" },
			]);
		}
	);

	it("leaves the kit, the copy and the offers as they were", async () => {
		const u = await asNewUser();
		const { copy } = await offered(u);
		wait(HOUR);
		await crisis(u);
		const now = () =>
			u.root.run(async (ctx) => ({
				copy: await ctx.db.get("kit_installs", copy._id),
				kit: await ctx.db.get("kits", copy.kitId),
				prefs: await ctx.db.query("preferences").collect(),
			}));
		const before = await now();
		await sweep(u);
		expect(await crises(u)).toHaveLength(1);
		expect(await now()).toEqual(before);
	});
});

describe("when a crisis row is shown", () => {
	/** The Monday after `NOW`. */
	const ENDS = WEEK + 7 * DAY;

	it("isn't in the week it was flagged in, whatever time the client sends, and is from its end", async () => {
		const u = await asNewUser();
		await offered(u);
		wait(HOUR);
		await crisis(u);
		await sweep(u);
		vi.setSystemTime(ENDS - 1);
		// The last is no date, which sorts after every one there is.
		for (const now of [
			ENDS + 7 * DAY,
			Number.NaN,
			Number.POSITIVE_INFINITY,
			Number.NEGATIVE_INFINITY,
			-1e300,
		]) {
			const early = await admin(u).query(api.admin.kitWatch.list, {
				kind: "crisis",
				now,
				paginationOpts: { cursor: null, numItems: 50 },
			});
			// An empty page with more behind it would say there was one.
			expect(early, `${now}`).toMatchObject({ isDone: true, page: [] });
		}

		vi.setSystemTime(ENDS);
		expect(await watch(u, "crisis")).toMatchObject([{ cases: 1, week: WEEK }]);
	});

	it("says nothing of a later week's, nor of a sweep that adds to its times, until that one ends", async () => {
		const u = await asNewUser();
		const { copy } = await offered(u);
		wait(HOUR);
		await crisis(u);
		await sweep(u);
		/** Someone else's of the same, found by that day's sweep. */
		const another = async (n: number) => {
			const other = await asNewUser(n, u.root);
			await other.t.mutation(api.kits.install.add, {
				kitId: copy.kitId,
				source: "shelf",
			});
			await offerOn(
				other,
				await copyOf(other, copy.kitId),
				await seedSession(u.root, other.profileId, { createdAt: Date.now() })
			);
			wait(HOUR);
			await crisis(other);
			await sweep(u);
		};

		vi.setSystemTime(ENDS + HOUR);
		const shown = await watch(u, "crisis");
		expect(shown).toMatchObject([{ cases: 1, week: WEEK }]);
		await another(2);
		expect(await watch(u, "crisis")).toEqual(shown);
		wait(DAY);
		await another(3);
		expect(await watch(u, "crisis")).toEqual(shown);

		vi.setSystemTime(ENDS + 7 * DAY);
		expect(await watch(u, "crisis")).toMatchObject([
			{ cases: 2, week: ENDS },
			{ cases: 1, week: WEEK },
		]);
	});

	it("comes in an order that says nothing of which was flagged first, across pages too", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const second = await install(u, undefined, "Another kit");
		const base: SaidOfCrisis = {
			crisisFirst: false,
			gap: "under_6h",
			itemKey: keyOf(copy),
			moment: "solo_path",
		};
		const flags: [Id<"kits">, SaidOfCrisis][] = [
			[copy.kitId, base],
			[copy.kitId, { ...base, crisisFirst: true }],
			[copy.kitId, { ...base, gap: "6_to_24h" }],
			[copy.kitId, { ...base, moment: "event_check_in" }],
			[copy.kitId, { ...base, itemKey: keyOf(copy, 1) }],
			[second.kitId, { ...base, itemKey: keyOf(second) }],
		];
		/** What's shown, a row a page, of these flagged in this order a day apart. */
		const shownOf = async (order: typeof flags) => {
			vi.setSystemTime(WEEK);
			for (const [kitId, said] of order) {
				await u.root.run((ctx) => flagCrisis(ctx, kitId, said));
				wait(DAY);
			}
			vi.setSystemTime(ENDS);
			const rows: unknown[] = [];
			let cursor: string | null = null;
			let done = false;
			while (!done) {
				const next: FunctionReturnType<typeof api.admin.kitWatch.list> =
					await admin(u).query(api.admin.kitWatch.list, {
						kind: "crisis",
						now: ENDS,
						paginationOpts: { cursor, numItems: 1 },
					});
				rows.push(...next.page);
				cursor = next.continueCursor;
				done = next.isDone;
			}
			await u.root.run(async (ctx) => {
				for (const flag of await ctx.db.query("kit_watch_flags").collect()) {
					await ctx.db.delete("kit_watch_flags", flag._id);
				}
			});
			return rows;
		};
		const forward = await shownOf(flags);
		expect(forward).toHaveLength(flags.length);
		expect(await shownOf([...flags].reverse())).toEqual(forward);
	});
});

type Reason = FunctionArgs<typeof api.kits.report.send>["reason"];
type Takedown = FunctionArgs<typeof api.admin.kitTakedowns.takeDown>;

const report = (u: SeededUser, kitId: Id<"kits">, reason: Reason) =>
	u.t.mutation(api.kits.report.send, { kitId, reason, surface: "page" });

async function openCase(u: SeededUser) {
	const [open] = await admin(u).query(api.admin.kitReports.listCases, {});
	if (!open) {
		throw new Error("no case");
	}
	return open.id;
}

const uphold = async (
	u: SeededUser,
	reason: FunctionArgs<typeof api.admin.kitReports.uphold>["reason"]
) =>
	await admin(u).mutation(api.admin.kitReports.uphold, {
		caseId: await openCase(u),
		note: "Take it out",
		reason,
	});

const delist = (
	u: SeededUser,
	kitId: Id<"kits">,
	reason: FunctionArgs<typeof api.admin.kitReports.delist>["reason"]
) =>
	admin(u).mutation(api.admin.kitReports.delist, {
		kitId,
		note: "Take it out",
		reason,
	});

const takeDown = (
	u: SeededUser,
	kitId: Id<"kits">,
	more: Partial<Takedown> = {}
) =>
	admin(u).mutation(api.admin.kitTakedowns.takeDown, {
		kitId,
		reason: "child_safety",
		...more,
	});

describe("an upheld report", () => {
	it.each<Reason>(["something_else", "self_harm"])(
		"of a shelf kit is flagged once decided, also when a serious one took it off first: %s",
		async (reason) => {
			const { maker, other } = await setUp();
			const kitId = await listed(maker);
			await report(other, kitId, reason);
			const caseId = await openCase(maker);
			expect(await watch(maker, "report")).toEqual([]);

			await uphold(maker, "health_claim");
			expect(await watch(maker, "report")).toEqual([
				{
					at: NOW,
					caseId,
					kind: "report",
					kitId,
					name: "Exam night",
					shelf: "delisted",
				},
			]);
			expect(await watch(maker, "banned")).toEqual([]);
		}
	);

	it("is flagged when taking the kit down answers it", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await report(other, kitId, "self_harm");
		const caseId = await openCase(maker);
		await takeDown(maker, kitId, { caseId });
		expect(await watch(maker, "report")).toMatchObject([
			{ caseId, shelf: "taken_down" },
		]);
	});

	it.each<[string, (u: SeededUser, kitId: Id<"kits">) => unknown]>([
		[
			"withdrew it",
			(u, kitId) =>
				u.t.mutation(api.kits.share.stop, { kitId, offShelf: true }),
		],
		[
			"deleted their account",
			(u) => u.root.run((ctx) => releaseKitsForDeletion(ctx, u.profileId)),
		],
	])(
		"is flagged when its maker %s before anyone decided",
		async (what, leave) => {
			const { maker, other } = await setUp();
			const kitId = await listed(maker);
			await add(other, kitId);
			await report(
				other,
				kitId,
				what === "withdrew it" ? "something_else" : "self_harm"
			);
			await leave(maker, kitId);
			await uphold(other, "self_harm");
			expect(await watch(other, "report")).toMatchObject([{ kitId }]);
			expect(await watch(other, "banned")).toMatchObject([
				{ kitId, reason: "self_harm" },
			]);
		}
	);

	it("isn't flagged when it was dismissed, or the kit was only ever shared by link", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await report(other, kitId, "self_harm");
		await admin(maker).mutation(api.admin.kitReports.dismiss, {
			caseId: await openCase(maker),
		});
		expect(await watch(maker, "report")).toEqual([]);

		const linked = await made(maker, { name: "By link" });
		await addByLink(maker, other, linked);
		await report(other, linked, "self_harm");
		await uphold(maker, "self_harm");
		expect(await watch(maker, "report")).toEqual([]);
		expect(await watch(maker, "banned")).toEqual([]);
	});
});

describe("banned content found on the shelf", () => {
	it("is flagged by an admin's delisting for what's banned for everyone, and no other", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await delist(maker, kitId, "extreme_cold");
		expect(await watch(maker, "banned")).toEqual([]);
		await admin(maker).mutation(api.admin.kitReports.relist, { kitId });

		await delist(maker, kitId, "eating_disorders");
		expect(await watch(maker, "banned")).toEqual([
			{
				at: NOW,
				kind: "banned",
				kitId,
				name: "Exam night",
				reason: "eating_disorders",
				shelf: "delisted",
			},
		]);
	});

	it("isn't by a report nobody has looked at, and is once it's upheld for that", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await report(other, kitId, "self_harm");
		expect(await watch(maker, "banned")).toEqual([]);
		await uphold(maker, "self_harm");
		expect(await watch(maker, "banned")).toMatchObject([
			{ reason: "self_harm" },
		]);
	});

	it("is by a takedown of the kit, or of an item people get now", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await takeDown(maker, kitId);
		expect(await watch(maker, "banned")).toMatchObject([
			{ kitId, reason: "child_safety", shelf: "taken_down" },
		]);

		const { maker: another } = await setUp();
		const second = await listed(another);
		const itemKey = await another.root.run(async (ctx) => {
			const kit = await ctx.db.get("kits", second);
			const live =
				kit?.liveVersionId &&
				(await ctx.db.get("kit_versions", kit.liveVersionId));
			return live ? live.items[0]?.itemKey : undefined;
		});
		await takeDown(another, second, { itemKey, reason: "illegal" });
		expect(await watch(another, "banned")).toMatchObject([
			{ kitId: second, reason: "illegal", shelf: "delisted" },
		]);
	});

	it("is one flag when the takedown follows the delisting, with the last reason", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await delist(maker, kitId, "self_harm");
		wait(HOUR);
		await takeDown(maker, kitId, { reason: "illegal" });
		expect(await watch(maker, "banned")).toMatchObject([
			{ at: NOW, reason: "illegal", shelf: "taken_down" },
		]);
	});

	it.each<[string, (u: SeededUser, kitId: Id<"kits">) => unknown, string]>([
		["upheld", (u) => uphold(u, "eating_disorders"), "eating_disorders"],
		[
			"answered with a takedown",
			async (u, kitId) =>
				takeDown(u, kitId, { caseId: await openCase(u), reason: "illegal" }),
			"illegal",
		],
		[
			"answered with an item's takedown",
			async (u, kitId) =>
				takeDown(u, kitId, {
					caseId: await openCase(u),
					itemKey: keyOf(await copyOf(u, kitId)),
					reason: "illegal",
				}),
			"illegal",
		],
	])(
		"is one flag when a report sent while it was delisted for it is %s",
		async (_how, decide, reason) => {
			const { maker, other } = await setUp();
			const kitId = await listed(maker);
			await add(other, kitId);
			await delist(maker, kitId, "self_harm");
			wait(HOUR);
			await report(other, kitId, "something_else");
			wait(HOUR);
			await decide(maker, kitId);
			expect(await watch(maker, "report")).toHaveLength(1);
			const rows = await watch(maker, "banned");
			expect(rows).toHaveLength(1);
			expect(rows).toMatchObject([{ at: NOW, reason }]);
		}
	);

	it("is by an item's takedown while the kit is delisted for something else", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await delist(maker, kitId, "extreme_cold");
		const itemKey = keyOf(await copyOf(maker, kitId));
		await takeDown(maker, kitId, { itemKey, reason: "illegal" });
		expect(await watch(maker, "banned")).toMatchObject([{ reason: "illegal" }]);
	});

	it("is another once the kit was back on the shelf in between", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await delist(maker, kitId, "self_harm");
		wait(HOUR);
		await admin(maker).mutation(api.admin.kitReports.relist, { kitId });
		await delist(maker, kitId, "eating_disorders");
		expect(await watch(maker, "banned")).toMatchObject([
			{ at: NOW + HOUR, reason: "eating_disorders" },
			{ at: NOW, reason: "self_harm" },
		]);
	});

	it("is another when a report upheld later finds something else on it", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await delist(maker, kitId, "self_harm");
		wait(HOUR);
		await admin(maker).mutation(api.admin.kitReports.relist, { kitId });
		wait(HOUR);
		await report(other, kitId, "something_else");
		wait(HOUR);
		await uphold(maker, "eating_disorders");
		const rows = await watch(maker, "banned");
		expect(rows).toHaveLength(2);
		expect(rows).toMatchObject([
			{ at: NOW + 3 * HOUR, reason: "eating_disorders" },
			{ at: NOW, reason: "self_harm" },
		]);
	});

	it("isn't of a kit that was never on the shelf, delisted or taken down", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		await addByLink(maker, other, kitId);
		await delist(maker, kitId, "self_harm");
		await takeDown(maker, kitId);
		expect(await watch(maker, "banned")).toEqual([]);
	});
});

describe("once a kit is gone", () => {
	it("a takedown drops how many felt worse, and keeps the crises it was near", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		const people = await threeWithIt(maker, kitId);
		for (const u of people) {
			await feltWorse(u, kitId);
		}
		const [first] = people;
		if (!first) {
			throw new Error("nobody");
		}
		await offerOn(
			first,
			await copyOf(first, kitId),
			await seedSession(first.root, first.profileId, { createdAt: Date.now() })
		);
		wait(HOUR);
		await crisis(first);
		await sweep(maker);
		expect(await watch(maker, "heavier")).toHaveLength(1);

		await takeDown(maker, kitId);
		expect(await watch(maker, "heavier")).toEqual([]);
		expect(await crises(maker)).toHaveLength(1);
	});

	it("an item's takedown drops its own count alone", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		for (const u of await threeWithIt(maker, kitId)) {
			await feltWorse(u, kitId, 0);
			await feltWorse(u, kitId, 1);
		}
		expect(await watch(maker, "heavier")).toHaveLength(2);
		const itemKey = keyOf(await copyOf(maker, kitId));
		await takeDown(maker, kitId, { itemKey });
		expect(await watch(maker, "heavier")).toMatchObject([
			{ item: "Call a friend", people: 3 },
		]);
	});

	it("deleting one takes its flags too", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);
		await maker.root.run((ctx) =>
			ctx.db.insert("kit_watch_flags", {
				at: NOW,
				itemKey: "k",
				kind: "heavier",
				kitId,
			})
		);
		await removeCopy(maker, kitId);
		const left = await maker.root.run(async (ctx) => ({
			flags: await ctx.db.query("kit_watch_flags").collect(),
			kit: await ctx.db.get("kits", kitId),
		}));
		expect(left).toEqual({ flags: [], kit: null });
	});
});
