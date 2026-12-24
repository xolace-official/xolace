// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { AnchorAnswer } from "../followUps/anchors";
import {
	becomeXolacer,
	cancelWelcome,
	seedSession,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import {
	asFirstShape,
	blockMakerOf,
	copyOf,
	FILLER,
	FIRST,
	install,
	keyOf,
	madeByPerson,
	plain,
	type SeedItem,
} from "./offers.helpers";

/** Unasked kit offers and the check-in after one (#1251). */

interface Captured {
	event: string;
	properties: Record<string, unknown>;
}
const h = vi.hoisted(() => ({ captured: [] as Captured[], plus: false }));
const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, args: Captured) => {
			h.captured.push(args);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () =>
	(await mocks()).revenuecatMock(() => h.plus)
);
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	let n = 0;
	class WorkflowManager extends real.WorkflowManager {
		start = () => {
			n += 1;
			return Promise.resolve(`wf_offer_${n}` as never);
		};
		cancel = () => Promise.resolve();
	}
	return { ...real, WorkflowManager };
});
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...(await mocks()).rateLimiterMock(),
}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 20, 12);
const EXAM_MIRROR = "Revision stops going in and the page blurs.";

beforeEach(() => {
	store.clear();
	h.captured = [];
	h.plus = false;
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** A session's check-in they just answered "Still sitting with it", its fit saved. */
async function answered(
	u: SeededUser,
	session: Partial<Doc<"sessions">> = {},
	card: Partial<Doc<"follow_up_cards">> = {}
) {
	const now = Date.now();
	const sessionId = await seedSession(u.root, u.profileId, {
		mirrorText: EXAM_MIRROR,
		state: "completed",
		...session,
	});
	const cardId = await u.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How is it sitting with you?",
			createdAt: now,
			emotionalProfileId: u.profileId,
			escalationDerived: false,
			resolvedAt: now,
			sessionId,
			status: "resolved",
			tier: "standard",
			userResponse: "still_here",
			workflowId: "wf1" as WorkflowId,
			...card,
		})
	);
	await u.root.action(internal.followUps.nextStep.fit, { cardId });
	return cardId;
}

const nextStep = (
	u: SeededUser,
	cardId: Id<"follow_up_cards">,
	answer: AnchorAnswer = "still_here"
) =>
	u.t.query(api.followUps.nextStep.get, {
		answer,
		canShowKitItem: true,
		cardId,
		now: Date.now(),
	});

describe("a follow-up's next step", () => {
	it("offers a fitting kit item to a build that can show one, and nothing without the arg", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const cardId = await answered(u);

		expect(await nextStep(u, cardId)).toEqual({
			kitItem: {
				installId: copy._id,
				itemKey: keyOf(copy),
				kind: "plain",
				kitId: copy.kitId,
				name: "Ten minutes away",
				need: "Exams",
			},
		});
		expect(
			await u.t.query(api.followUps.nextStep.get, {
				answer: "still_here",
				cardId,
			})
		).toBeNull();
		expect(
			await u.t.query(api.followUps.nextStep.get, {
				answer: "heavier",
				canShowKitItem: true,
				cardId,
			})
		).toBeNull();
	});
});

const shown = async (u: SeededUser, cardId: Id<"follow_up_cards">) => {
	const offer = (await nextStep(u, cardId))?.kitItem;
	if (!offer) {
		throw new Error("nothing offered");
	}
	return await u.t.mutation(api.kits.experimentCard.shown, {
		from: { cardId, moment: "next_step" },
		installId: offer.installId,
		itemKey: offer.itemKey,
	});
};

const offered = async (u: SeededUser, cardId: Id<"follow_up_cards">) =>
	(await nextStep(u, cardId))?.kitItem !== undefined;

/** Their check-ins after an offer, newest last. */
const checkIns = (u: SeededUser) =>
	u.root.run(async (ctx) =>
		(await ctx.db.query("follow_up_cards").collect()).filter(
			(c) => c.stressExperiment
		)
	);

const sent = (event: string) =>
	h.captured.filter((c) => c.event === event).map((c) => c.properties);

/** "Not now" on the offer made at this check-in. */
const notNow = async (u: SeededUser, cardId: Id<"follow_up_cards">) =>
	await u.t.mutation(api.kits.experimentCard.dismiss, {
		from: { cardId, moment: "next_step" },
	});

describe("how often", () => {
	it("writes the check-in once the row is shown, once however often it's sent", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const cardId = await answered(u);

		await nextStep(u, cardId);
		expect(await checkIns(u)).toEqual([]);

		await shown(u, cardId);
		await shown(u, cardId);
		expect(await checkIns(u)).toEqual([
			expect.objectContaining({
				status: "pending",
				stressExperiment: expect.objectContaining({
					installId: copy._id,
					itemKey: keyOf(copy),
					moment: "next_step",
					offeredAt: Date.now(),
				}),
			}),
		]);
		// Still on screen, so still drawn.
		expect(await offered(u, cardId)).toBe(true);
		expect(sent("stress_experiment_offered")).toEqual([
			{
				item_kind: "plain",
				kit_source: "shelf",
				maker_type: "team",
				moment: "next_step",
				plan: "free",
			},
		]);
	});

	it.each([
		["free", false],
		["Plus", true],
	])("one open, one a session, two a week on %s", async (_plan, plus) => {
		h.plus = plus;
		const u = await asNewUser();
		await install(u);
		await install(
			u,
			[plain("A page of notes", FIRST.whenToUse), ...FILLER],
			"Revision, calmer"
		);
		const first = await answered(u);
		await shown(u, first);

		const second = await answered(u);
		expect(await offered(u, second)).toBe(false);

		await notNow(u, first);
		expect(await offered(u, first)).toBe(false);
		await shown(u, second);
		await notNow(u, second);

		const third = await answered(u);
		expect(await offered(u, third)).toBe(false);

		vi.setSystemTime(NOW + 7 * DAY + 1000);
		expect(await offered(u, third)).toBe(true);
	});
});

describe("what holds an offer back", () => {
	it.each([
		["a gentle session", { safeguardLevel: "gentle" as const }],
		["an elevated one", { safeguardLevel: "elevated" as const }],
		["one that escalated", { escalationTriggered: true }],
	])("%s", async (_what, session) => {
		const u = await asNewUser();
		await install(u);
		expect(await offered(u, await answered(u, session))).toBe(false);
	});

	it("their latest session at elevated, and three days after an escalation", async () => {
		const u = await asNewUser();
		await install(u);
		const cardId = await answered(u);
		const latest = await seedSession(u.root, u.profileId, {
			createdAt: Date.now() + 1,
			safeguardLevel: "elevated",
		});
		expect(await offered(u, cardId)).toBe(false);

		await u.root.run((ctx) => ctx.db.delete("sessions", latest));
		expect(await offered(u, cardId)).toBe(true);

		await u.root.run((ctx) =>
			ctx.db.insert("escalation_events", {
				actionTaken: "resources_shown",
				createdAt: Date.now(),
				emotionalProfileId: u.profileId,
				resourcesPresented: [],
				reviewedByHuman: false,
				triggerConfidence: 1,
				triggerEvidence: "",
				triggerType: "crisis_keywords",
			})
		);
		expect(await offered(u, cardId)).toBe(false);
		vi.setSystemTime(Date.now() + 3 * DAY + 1000);
		expect(await offered(u, cardId)).toBe(true);
	});

	it("memory off, the setting off, this kit's switch, and kits off", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const cardId = await answered(u);
		expect(await offered(u, cardId)).toBe(true);

		await u.t.mutation(api.preferences.update, { suggestFromKits: false });
		expect(await offered(u, cardId)).toBe(false);
		await u.t.mutation(api.preferences.update, { suggestFromKits: true });

		await u.t.mutation(api.kits.install.setOffers, {
			installId: copy._id,
			on: false,
		});
		expect(await offered(u, cardId)).toBe(false);
		await u.t.mutation(api.kits.install.setOffers, {
			installId: copy._id,
			on: true,
		});
		expect(await offered(u, cardId)).toBe(true);

		vi.stubEnv("KITS_ENABLED", "false");
		expect(await offered(u, cardId)).toBe(false);
		vi.unstubAllEnvs();

		await u.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		expect(await offered(u, cardId)).toBe(false);
	});

	it("an offer already on screen, once its kit is delisted or an escalation lands", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const cardId = await answered(u);
		await shown(u, cardId);
		expect(await offered(u, cardId)).toBe(true);

		const delist = (delistedAt?: number) =>
			u.root.run(async (ctx) => {
				const version = await ctx.db
					.query("kit_versions")
					.withIndex("by_kit_and_number", (q) => q.eq("kitId", copy.kitId))
					.first();
				if (version) {
					await ctx.db.patch("kit_versions", version._id, { delistedAt });
				}
			});
		await delist(Date.now());
		expect(await offered(u, cardId)).toBe(false);
		await delist();
		expect(await offered(u, cardId)).toBe(true);

		await seedSession(u.root, u.profileId, { safeguardLevel: "elevated" });
		expect(await offered(u, cardId)).toBe(false);
	});

	it("a kit whose maker they blocked, one already on screen too, and for them alone", async () => {
		const u = await asNewUser();
		const other = await asNewUser(2, u.root);
		const copy = await install(u);
		await madeByPerson(copy, await asNewUser(3, u.root));
		await other.t.mutation(api.kits.install.add, {
			kitId: copy.kitId,
			source: "shelf",
		});
		await vi.advanceTimersByTimeAsync(1);
		await u.root.finishInProgressScheduledFunctions();
		const cardId = await answered(u);
		const theirs = await answered(other);
		await shown(u, cardId);
		expect(await offered(u, cardId)).toBe(true);

		await blockMakerOf(u, copy.kitId);

		expect(await offered(u, cardId)).toBe(false);
		expect(await offered(other, theirs)).toBe(true);
		await asFirstShape(u);
		expect(await offered(u, cardId)).toBe(false);
	});

	it("a kit that shows a Xolacer, once they blocked the same person from another kit", async () => {
		const u = await asNewUser();
		const maker = await asNewUser(2, u.root);
		const theirs = await install(u, FILLER.concat(plain("Rest", "Later")), "2");
		await madeByPerson(theirs, maker);
		const copy = await install(u);
		await madeByPerson(copy, maker);
		await becomeXolacer(maker);
		await u.root.run((ctx) =>
			ctx.db.patch("kits", copy.kitId, { makerType: "xolacer" })
		);
		const cardId = await answered(u);
		expect((await nextStep(u, cardId))?.kitItem?.installId).toBe(copy._id);

		await blockMakerOf(u, theirs.kitId);

		const page = await u.t.query(api.kits.page.get, { kitId: copy.kitId });
		expect(page).toMatchObject({ kit: { maker: { type: "xolacer" } } });
		expect(await offered(u, cardId)).toBe(false);
	});

	it("a kit the AI may not read, or a taken down item", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const cardId = await answered(u);

		const [version] = await u.root.run((ctx) =>
			ctx.db
				.query("kit_versions")
				.withIndex("by_kit_and_number", (q) => q.eq("kitId", copy.kitId))
				.collect()
		);
		await u.root.run((ctx) =>
			ctx.db.patch("kit_versions", version._id, { delistedAt: Date.now() })
		);
		expect(await offered(u, cardId)).toBe(false);

		await u.root.run(async (ctx) => {
			await ctx.db.patch("kit_versions", version._id, {
				delistedAt: undefined,
			});
			await ctx.db.patch("kits", copy.kitId, {
				itemsTakenDown: copy.items.map((i) => i.itemKey),
			});
		});
		expect(await offered(u, cardId)).toBe(false);
	});
});

/** The solo path's offer on a session they've just confirmed the mirror of. */
const solo = async (u: SeededUser, session: Partial<Doc<"sessions">> = {}) => {
	const sessionId = await seedSession(u.root, u.profileId, {
		mirrorText: EXAM_MIRROR,
		state: "confirmed",
		...session,
	});
	return {
		offer: (canShowKitItem?: true) =>
			u.t.action(api.kits.soloOffer.get, { canShowKitItem, sessionId }),
		sessionId,
	};
};

const rest = { howToTell: "", steps: ["Go"], whenToUse: FIRST.whenToUse };
const VENT = { ...rest, kind: "vent" as const, name: "Say it out loud" };
const REFLECTION = { ...rest, kind: "reflection" as const, name: "Write it" };
const TRACK = {
	...rest,
	contentKey: "rain",
	kind: "track" as const,
	name: "Rain for revising",
};

const seedTrack = (u: SeededUser) =>
	u.root.run((ctx) =>
		ctx.db.insert("audio_tracks", {
			active: true,
			durationSec: 60,
			family: "music",
			key: "rain",
			sha256: "a",
			slug: "rain",
			sourceTags: [],
			tags: [],
			thumbKey: "rain",
			thumbSha256: "b",
			title: "Rain",
			topic: "rain",
		})
	);

describe("the solo path", () => {
	it("offers an item that fits the mirror, once a build can show it, and makes its check-in when shown", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const { offer, sessionId } = await solo(u);

		expect(await offer()).toEqual({});
		const at = { installId: copy._id, itemKey: keyOf(copy) };
		expect(await offer(true)).toEqual({
			kitItem: expect.objectContaining({ ...at, name: "Ten minutes away" }),
		});
		expect(await checkIns(u)).toEqual([]);

		await u.t.mutation(api.kits.experimentCard.shown, {
			...at,
			from: { moment: "solo_path", sessionId },
		});
		expect((await checkIns(u))[0]?.stressExperiment).toMatchObject({
			...at,
			moment: "solo_path",
			sessionId,
		});
	});

	it("offers nothing that only faintly fits", async () => {
		const u = await asNewUser();
		await install(u);
		const { offer } = await solo(u, { mirrorText: "Dinner with your sister." });
		expect(await offer(true)).toEqual({});
	});

	it.each<[string, (u: SeededUser, copy: Doc<"kit_installs">) => unknown]>([
		[
			"their kit's suggestions are off",
			(u, copy) =>
				u.t.mutation(api.kits.install.setOffers, {
					installId: copy._id,
					on: false,
				}),
		],
		[
			"they blocked its maker",
			async (u, copy) => {
				await madeByPerson(copy, await asNewUser(2, u.root));
				await blockMakerOf(u, copy.kitId);
			},
		],
		[
			"every item is quiet",
			(u, copy) =>
				u.root.run((ctx) =>
					ctx.db.patch("kit_installs", copy._id, {
						items: copy.items.map((i) => ({ ...i, quietUntil: NOW + DAY })),
					})
				),
		],
	])("fits nothing to the mirror when %s", async (_what, change) => {
		const u = await asNewUser();
		const copy = await install(u);
		const { sessionId } = await solo(u);
		const begin = () =>
			u.t.mutation(internal.kits.soloOffer.begin, { sessionId });
		expect(await begin()).not.toBeNull();
		await change(u, copy);
		expect(await begin()).toBeNull();
	});

	it("never offers a reflection, which the next step may", async () => {
		const u = await asNewUser();
		await install(u, [REFLECTION, ...FILLER]);
		expect((await (await solo(u)).offer(true)).kitItem?.kind).not.toBe(
			"reflection"
		);
		const cardId = await answered(u);
		expect((await nextStep(u, cardId))?.kitItem?.kind).toBe("reflection");
	});
});

describe("only what they can use", () => {
	it("a track only with Xolace+", async () => {
		const u = await asNewUser();
		await seedTrack(u);
		await install(u, [TRACK, ...FILLER]);
		const cardId = await answered(u);
		expect((await nextStep(u, cardId))?.kitItem?.kind).not.toBe("track");
		h.plus = true;
		expect((await nextStep(u, cardId))?.kitItem?.kind).toBe("track");
	});

	it("a vent only while today's minutes last", async () => {
		const u = await asNewUser();
		await install(u, [VENT, ...FILLER]);
		const cardId = await answered(u);
		expect((await nextStep(u, cardId))?.kitItem?.kind).toBe("vent");
		await u.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", u.profileId, {
				ventDailyMinutesUsed: 2,
				ventDailyResetAt: Date.now(),
			})
		);
		expect((await nextStep(u, cardId))?.kitItem?.kind).not.toBe("vent");
	});
});

type From = FunctionArgs<typeof api.kits.experimentCard.shown>["from"];

/** The app draws this item of their copy: whether the server lets it stand. */
const showItem = async (u: SeededUser, copy: Doc<"kit_installs">, from: From) =>
	await u.t.mutation(api.kits.experimentCard.shown, {
		from,
		installId: copy._id,
		itemKey: keyOf(copy),
	});

/** Refused, whoever asks, with nothing written or counted. */
async function refuses(u: SeededUser, copy: Doc<"kit_installs">, from: From) {
	expect(await showItem(u, copy, from)).toBe(false);
	expect(await checkIns(u)).toEqual([]);
	expect(sent("stress_experiment_offered")).toEqual([]);
}

const versionOf = (u: SeededUser, copy: Doc<"kit_installs">) =>
	u.root.run(async (ctx) => {
		const version = await ctx.db
			.query("kit_versions")
			.withIndex("by_kit_and_number", (q) => q.eq("kitId", copy.kitId))
			.first();
		if (!version) {
			throw new Error("no version");
		}
		return version._id;
	});

const patchFirst = (
	u: SeededUser,
	copy: Doc<"kit_installs">,
	fields: Partial<Doc<"kit_installs">["items"][number]>
) =>
	u.root.run((ctx) =>
		ctx.db.patch("kit_installs", copy._id, {
			items: copy.items.map((item, i) =>
				i === 0 ? { ...item, ...fields } : item
			),
		})
	);

/** An offer drawn just before something changed: the server asks every rule again. */
describe("refused as it's shown", () => {
	type Change = (u: SeededUser, copy: Doc<"kit_installs">) => Promise<unknown>;
	const changes: [string, SeedItem, Change][] = [
		[
			"the kit was delisted",
			FIRST,
			async (u, copy) => {
				const version = await versionOf(u, copy);
				await u.root.run((ctx) =>
					ctx.db.patch("kit_versions", version, { delistedAt: Date.now() })
				);
			},
		],
		[
			"the item was taken down",
			FIRST,
			(u, copy) =>
				u.root.run((ctx) =>
					ctx.db.patch("kits", copy.kitId, { itemsTakenDown: [keyOf(copy)] })
				),
		],
		[
			"they stopped this kit's suggestions",
			FIRST,
			(u, copy) =>
				u.t.mutation(api.kits.install.setOffers, {
					installId: copy._id,
					on: false,
				}),
		],
		[
			"it felt worse after twice",
			FIRST,
			(u, copy) => patchFirst(u, copy, { heavierCount: 2 }),
		],
		[
			"it's paused for 30 days",
			FIRST,
			(u, copy) => patchFirst(u, copy, { quietUntil: Date.now() + DAY }),
		],
		[
			"their Xolace+ ended, on a track",
			TRACK,
			() => {
				h.plus = false;
				return Promise.resolve();
			},
		],
		[
			"the track was retired",
			TRACK,
			(u) =>
				u.root.run(async (ctx) => {
					for (const track of await ctx.db.query("audio_tracks").collect()) {
						await ctx.db.patch("audio_tracks", track._id, {
							retiredAt: Date.now(),
						});
					}
				}),
		],
		[
			"today's vent minutes ran out",
			VENT,
			(u) => {
				h.plus = false;
				return u.root.run((ctx) =>
					ctx.db.patch("emotional_profiles", u.profileId, {
						ventDailyMinutesUsed: 2,
						ventDailyResetAt: Date.now(),
					})
				);
			},
		],
		[
			"memory went off",
			FIRST,
			(u) =>
				u.root.run(async (ctx) => {
					const prefs = await ctx.db
						.query("preferences")
						.withIndex("by_profile", (q) =>
							q.eq("emotionalProfileId", u.profileId)
						)
						.unique();
					if (prefs) {
						await ctx.db.patch("preferences", prefs._id, {
							personalMemoryEnabled: false,
						});
					}
				}),
		],
	];

	it.each(changes)("%s", async (_what, item, change) => {
		h.plus = true;
		const u = await asNewUser();
		await seedTrack(u);
		await u.t.mutation(api.preferences.update, { personalMemoryEnabled: true });
		const copy = await install(u, [item, ...FILLER]);
		const { sessionId } = await solo(u);
		await change(u, copy);
		await refuses(u, copy, { moment: "solo_path", sessionId });
	});

	it("each of them stands with nothing changed", async () => {
		h.plus = true;
		const u = await asNewUser();
		await seedTrack(u);
		for (const [n, item] of [FIRST, TRACK].entries()) {
			const copy = await install(u, [item, ...FILLER], `Kit ${n}`);
			const { sessionId } = await solo(u);
			const from = { moment: "solo_path" as const, sessionId };
			expect(await showItem(u, copy, from)).toBe(true);
			expect(await showItem(u, copy, from)).toBe(true);
			await u.t.mutation(api.kits.experimentCard.dismiss, { from });
		}
		vi.setSystemTime(NOW + 8 * DAY);
		const copy = await install(u, [VENT, ...FILLER], "Kit 3");
		const { sessionId } = await solo(u);
		expect(await showItem(u, copy, { moment: "solo_path", sessionId })).toBe(
			true
		);
	});
});

it("refuses an offer drawn again once an escalation lands, though it stood before", async () => {
	const u = await asNewUser();
	const copy = await install(u);
	const { sessionId } = await solo(u);
	const from = { moment: "solo_path" as const, sessionId };
	expect(await showItem(u, copy, from)).toBe(true);
	await seedSession(u.root, u.profileId, {
		createdAt: Date.now() + 1,
		safeguardLevel: "elevated",
	});
	expect(await showItem(u, copy, from)).toBe(false);
});

/** Each on its own, with their latest session calm and nothing else held. */
describe("the safety holds, one at a time", () => {
	it.each<[string, Partial<Doc<"sessions">>, Partial<Doc<"follow_up_cards">>]>([
		["a check-in from an escalation", {}, { escalationDerived: true }],
		["an acute check-in", {}, { tier: "acute" }],
		["a session that escalated", { escalationTriggered: true }, {}],
		["a session at gentle", { safeguardLevel: "gentle" }, {}],
		[
			"a session whose flag Not quite lowered",
			{ flagLoweredAt: NOW, safeguardLevel: "none" },
			{},
		],
	])("%s", async (_what, session, card) => {
		const u = await asNewUser();
		const copy = await install(u);
		const cardId = await answered(u, session, card);
		await seedSession(u.root, u.profileId, { createdAt: Date.now() + 1 });
		await refuses(u, copy, { cardId, moment: "next_step" });
	});

	it("another check-in from an escalation, still open", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		await answered(
			u,
			{},
			{
				escalationDerived: true,
				resolvedAt: undefined,
				status: "pending",
				tier: "acute",
				userResponse: undefined,
			}
		);
		const cardId = await answered(u);
		await refuses(u, copy, { cardId, moment: "next_step" });
	});
});

it.each<[string, (u: SeededUser, copy: Doc<"kit_installs">) => unknown]>([
	[
		"three days after an escalation",
		(u) =>
			u.root.run((ctx) =>
				ctx.db.insert("escalation_events", {
					actionTaken: "resources_shown",
					createdAt: Date.now() - DAY,
					emotionalProfileId: u.profileId,
					resourcesPresented: [],
					reviewedByHuman: false,
					triggerConfidence: 1,
					triggerEvidence: "",
					triggerType: "crisis_keywords",
				})
			),
	],
	[
		"an item's 30 days",
		(u, copy) => patchFirst(u, copy, { quietUntil: Date.now() + DAY }),
	],
])(
	"a phone days fast, or sending no real time, doesn't end %s early",
	async (_what, hold) => {
		const u = await asNewUser();
		const copy = await install(u);
		const cardId = await answered(u);
		const onPhone = (now: number) =>
			u.t.query(api.followUps.nextStep.get, {
				answer: "still_here",
				canShowKitItem: true,
				cardId,
				now,
			});
		const fast = Date.now() + 4 * DAY;
		expect((await onPhone(fast))?.kitItem?.itemKey).toBe(keyOf(copy));
		await hold(u, copy);
		for (const now of [fast, Number.NaN]) {
			expect((await onPhone(now))?.kitItem?.itemKey).not.toBe(keyOf(copy));
		}
	}
);

describe("leaving an offer that was drawn", () => {
	const left = async (moment: From["moment"], escalates: boolean) => {
		const u = await asNewUser();
		const copy = await install(u);
		const from: From =
			moment === "next_step"
				? { cardId: await answered(u), moment }
				: { moment, sessionId: (await solo(u)).sessionId };
		expect(await showItem(u, copy, from)).toBe(true);
		if (escalates) {
			await seedSession(u.root, u.profileId, {
				createdAt: Date.now() + 1,
				safeguardLevel: "elevated",
			});
			expect(await showItem(u, copy, from)).toBe(false);
		}
		await u.t.mutation(api.kits.experimentCard.dismiss, { from });
		expect((await checkIns(u)).map((c) => c.status)).toEqual(["expired"]);
		return (await copyOf(u, copy._id)).items[0]?.ignoredCount;
	};

	it.each(["next_step", "solo_path"] as const)(
		"counts as passing on it, unless it was refused since: %s",
		async (moment) => {
			expect(await left(moment, false)).toBe(1);
			expect(await left(moment, true)).toBeUndefined();
		}
	);
});

/** A tool they told Xolace about themselves. */
const ownTool = (u: SeededUser) =>
	u.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: u.profileId,
			importance: 0.9,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			sightings: 1,
			source: { kind: "user" },
			status: "confirmed",
			text: "A walk helps when revision stops going in.",
			tool: { name: "a walk", steps: [], whenToUse: FIRST.whenToUse },
			type: "tool",
			version: 1,
		})
	);

describe("which of their tools", () => {
	const kitToolOf = (copy: Doc<"kit_installs">) =>
		copy.items[0]?.toolId as Id<"memory_items">;
	const fits = (
		u: SeededUser,
		cardId: Id<"follow_up_cards">,
		fittingTools: Id<"memory_items">[]
	) =>
		u.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", cardId, { fittingTools })
		);

	it("offers no kit item when none was found to fit", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const cardId = await answered(u);
		await fits(u, cardId, []);
		expect(await offered(u, cardId)).toBe(false);
		await fits(u, cardId, [kitToolOf(copy)]);
		expect(await offered(u, cardId)).toBe(true);
	});

	it("offers none when one of their own fits better", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const own = await ownTool(u);
		const cardId = await answered(u);
		await fits(u, cardId, [own, kitToolOf(copy)]);
		expect(await nextStep(u, cardId)).toMatchObject({ tool: { id: own } });
		expect(await offered(u, cardId)).toBe(false);
		await fits(u, cardId, [kitToolOf(copy), own]);
		expect(await offered(u, cardId)).toBe(true);
	});

	it("offers none after Didn't get to it, which keeps the tool asked about", async () => {
		const u = await asNewUser();
		const copy = await install(u);
		const own = await ownTool(u);
		const cardId = await answered(
			u,
			{},
			{
				anchorItemId: own,
				anchorKind: "tool",
				anchorQuestion: "Did a walk help?",
				resolvedAt: undefined,
				status: "shown",
				userResponse: undefined,
			}
		);
		await fits(u, cardId, [kitToolOf(copy)]);
		expect((await nextStep(u, cardId, "not_this_time"))?.kitItem).toBeDefined();
		const again = await nextStep(u, cardId, "didnt_get_to_it");
		expect(again).toMatchObject({ tool: { id: own } });
		expect(again?.kitItem).toBeUndefined();
	});
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** The check-in after an offer, back once they open the app the next day. */
async function comeBack(u: SeededUser) {
	later(DAY);
	await u.t.mutation(api.followUps.markReturn, {});
	return await u.t.query(api.followUps.waiting.getWaitingCard, {
		now: Date.now(),
	});
}

const respond = async (
	u: SeededUser,
	cardId: Id<"follow_up_cards">,
	anchorAnswer: "heavier" | "helped" | "didnt_get_to_it" | "not_this_time"
) =>
	await u.t.mutation(api.followUps.resolveCard, {
		anchorAnswer,
		cardId,
		response: "still_here",
	});

/** An offer made and answered; a week on, so the caps are clear. */
async function offeredThenAnswered(
	u: SeededUser,
	answer: Parameters<typeof respond>[2]
) {
	await shown(u, await answered(u));
	const back = await comeBack(u);
	if (!back) {
		throw new Error("the check-in didn't come back");
	}
	await respond(u, back._id, answer);
	later(7 * DAY);
}

const used = async (u: SeededUser, copy: Doc<"kit_installs">) =>
	await u.t.mutation(api.kits.itemUse.markUsed, {
		installId: copy._id,
		itemKey: keyOf(copy),
		signal: "did_it",
	});

const firstOffered = async (u: SeededUser) =>
	(await nextStep(u, await answered(u)))?.kitItem?.name;

describe("the check-in after", () => {
	it("asks if the item helped, by name, and takes Felt worse after as heavier", async () => {
		const u = await asNewUser();
		await cancelWelcome(u.root);
		await install(u);
		await shown(u, await answered(u));

		const back = await comeBack(u);
		expect(back?.anchor?.question).toBe(
			"You tried Ten minutes away. Did it help?"
		);
		expect(back?.anchor?.answers.map((a) => a.label)).toEqual([
			"It helped",
			"A little",
			"Not this time",
			"Felt worse after",
			"Didn't get to it",
		]);
		await respond(u, back?._id as Id<"follow_up_cards">, "heavier");
		const [card] = await checkIns(u);
		expect(card).toMatchObject({ status: "resolved", userResponse: "heavier" });
		expect(sent("follow_up_resolved")).toEqual([
			expect.objectContaining({
				anchor_answer: "heavier",
				item_kind: "plain",
				kit_source: "shelf",
				maker_type: "team",
				tool_origin: "kit",
			}),
		]);
	});

	it.each([
		["Ten minutes away", "You tried Ten minutes away. Did it help?"],
		["A walk after the breakup", "You tried something new. Did it help?"],
		["Exams, one page", "You tried something new. Did it help?"],
	])("nudges about %s without giving the kit away", async (name, body) => {
		const u = await asNewUser();
		await install(u, [plain(name, FIRST.whenToUse), ...FILLER]);
		await shown(u, await answered(u));
		const [card] = await checkIns(u);
		await u.root.mutation(internal.followUps.sendFollowUpNudge, {
			workflowId: card.workflowId as WorkflowId,
		});
		const nudges = await u.root.run((ctx) =>
			ctx.db
				.query("outreach")
				.withIndex("by_follow_up", (q) => q.eq("followUpId", card._id))
				.collect()
		);
		expect(nudges.map((n) => n.content.body)).toEqual([body]);
	});

	it("doesn't take the place of a session's own follow-up", async () => {
		const u = await asNewUser();
		await cancelWelcome(u.root);
		await install(u);
		await shown(u, await answered(u));
		const own = await answered(
			u,
			{},
			{ resolvedAt: undefined, status: "pending", userResponse: undefined }
		);
		expect((await comeBack(u))?._id).toBe(own);
		expect((await checkIns(u))[0]?.status).toBe("pending");
	});

	it("isn't nudged about while a session's own follow-up is due or waiting", async () => {
		const u = await asNewUser();
		await install(u);
		await shown(u, await answered(u));
		const [card] = await checkIns(u);
		const own = await answered(
			u,
			{},
			{ resolvedAt: undefined, status: "pending", userResponse: undefined }
		);
		const nudges = async () => {
			await u.root.mutation(internal.followUps.sendFollowUpNudge, {
				workflowId: card.workflowId as WorkflowId,
			});
			return await u.root.run(async (ctx) => {
				const rows = await ctx.db
					.query("outreach")
					.withIndex("by_follow_up", (q) => q.eq("followUpId", card._id))
					.collect();
				return rows.length;
			});
		};
		const setOwn = (change: Partial<Doc<"follow_up_cards">>) =>
			u.root.run((ctx) => ctx.db.patch("follow_up_cards", own, change));

		later(DAY);
		expect(await nudges()).toBe(0);
		await setOwn({ readyAt: Date.now(), status: "ready" });
		expect(await nudges()).toBe(0);
		await setOwn({ status: "resolved" });
		expect(await nudges()).toBe(1);
	});

	it("comes back though an old follow-up was never opened", async () => {
		const u = await asNewUser();
		await cancelWelcome(u.root);
		await install(u);
		const stale = Date.now() - 4 * DAY;
		await answered(
			u,
			{},
			{
				createdAt: stale,
				readyAt: stale,
				resolvedAt: undefined,
				status: "ready",
				userResponse: undefined,
			}
		);
		await shown(u, await answered(u));
		expect((await comeBack(u))?._id).toBe((await checkIns(u))[0]?._id);
	});

	it("never offers another item from its own next step", async () => {
		const u = await asNewUser();
		await cancelWelcome(u.root);
		await install(u);
		const second = await install(
			u,
			[plain("A page of notes", FIRST.whenToUse), ...FILLER],
			"Revision, calmer"
		);
		await shown(u, await answered(u));
		const back = await comeBack(u);
		const cardId = back?._id as Id<"follow_up_cards">;
		await respond(u, cardId, "not_this_time");
		await u.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", cardId, {
				fittingTools: [second.items[0]?.toolId as Id<"memory_items">],
			})
		);

		expect(
			(await nextStep(u, cardId, "not_this_time"))?.kitItem
		).toBeUndefined();
		expect(await showItem(u, second, { cardId, moment: "next_step" })).toBe(
			false
		);
		expect(await checkIns(u)).toHaveLength(1);
	});

	it("isn't closed by a late Not now once it's back to be answered", async () => {
		const u = await asNewUser();
		await cancelWelcome(u.root);
		await install(u);
		const cardId = await answered(u);
		await shown(u, cardId);
		const back = await comeBack(u);
		await notNow(u, cardId);
		expect(await checkIns(u)).toEqual([
			expect.objectContaining({ _id: back?._id, status: "ready" }),
		]);
		expect(sent("stress_experiment_ended")).toEqual([]);
	});

	it("stops offering an item after two Felt worse after, until they use it themselves", async () => {
		const u = await asNewUser();
		await cancelWelcome(u.root);
		const copy = await install(u);
		await offeredThenAnswered(u, "heavier");
		expect(await firstOffered(u)).toBe(FIRST.name);
		await offeredThenAnswered(u, "heavier");
		expect(await firstOffered(u)).not.toBe(FIRST.name);

		await used(u, copy);
		expect(await firstOffered(u)).toBe(FIRST.name);
	});

	it("pauses an item for 30 days after two offers they passed on", async () => {
		const u = await asNewUser();
		await install(u);
		for (let n = 0; n < 2; n += 1) {
			const cardId = await answered(u);
			await shown(u, cardId);
			await notNow(u, cardId);
			later(7 * DAY);
		}
		expect(await firstOffered(u)).not.toBe(FIRST.name);
		later(24 * DAY);
		expect(await firstOffered(u)).toBe(FIRST.name);
	});
});

it("leaves another person's kits, check-ins and sessions alone", async () => {
	const u = await asNewUser();
	const other = await asNewUser(2, u.root);
	const copy = await install(u);
	const cardId = await answered(u);
	const mine = await solo(u);
	const at = { installId: copy._id, itemKey: keyOf(copy) };
	const showAs = (who: SeededUser, onCard: Id<"follow_up_cards">) =>
		who.t.mutation(api.kits.experimentCard.shown, {
			...at,
			from: { cardId: onCard, moment: "next_step" },
		});

	// On their check-in, then on the other person's own but with this kit.
	await showAs(other, cardId);
	await showAs(other, await answered(other));
	// And with a kit of their own, on this person's check-in and session.
	const own = await install(other, [FIRST, ...FILLER], "Their own kit");
	for (const from of [
		{ cardId, moment: "next_step" as const },
		{ moment: "solo_path" as const, sessionId: mine.sessionId },
	]) {
		expect(await showItem(other, own, from)).toBe(false);
	}
	expect(await checkIns(u)).toEqual([]);
	expect(
		await other.t.action(api.kits.soloOffer.get, {
			canShowKitItem: true,
			sessionId: mine.sessionId,
		})
	).toEqual({});

	await showAs(u, cardId);
	await notNow(other, cardId);
	await other.t.mutation(api.kits.install.setOffers, {
		installId: copy._id,
		on: false,
	});
	expect(await checkIns(u)).toEqual([
		expect.objectContaining({
			emotionalProfileId: u.profileId,
			status: "pending",
		}),
	]);
	expect((await copyOf(u, copy._id)).offersOff).toBeUndefined();
});

describe("one end for every offer", () => {
	it("answered: with the answer, and whether they finished it", async () => {
		const u = await asNewUser();
		await cancelWelcome(u.root);
		const copy = await install(u);
		await shown(u, await answered(u));
		await used(u, copy);
		expect(sent("tool_used")).toEqual([
			expect.objectContaining({ from_stress_experiment: true }),
		]);

		const back = await comeBack(u);
		const id = back?._id as Id<"follow_up_cards">;
		await respond(u, id, "helped");
		await respond(u, id, "helped");
		expect(sent("stress_experiment_ended")).toEqual([
			{ answer: "helped", how: "answered", tried: true },
		]);
	});

	it("dismissed: once, however often it's sent", async () => {
		const u = await asNewUser();
		await install(u);
		const cardId = await answered(u);
		await shown(u, cardId);
		await notNow(u, cardId);
		await notNow(u, cardId);
		expect(sent("stress_experiment_ended")).toEqual([
			{ how: "dismissed", tried: false },
		]);
	});

	it.each(["never came back", "came back and left it", "saw it and left it"])(
		"lapsed: they %s",
		async (how) => {
			const u = await asNewUser();
			await cancelWelcome(u.root);
			await install(u);
			await shown(u, await answered(u));
			const [card] = await checkIns(u);
			if (how === "never came back") {
				await u.root.mutation(internal.followUps.markCardExpired, {
					workflowId: card.workflowId as WorkflowId,
				});
			} else {
				await comeBack(u);
				if (how === "saw it and left it") {
					await u.t.mutation(api.followUps.markShown, { cardId: card._id });
				}
				later(3 * DAY + 1000);
				await vi.advanceTimersByTimeAsync(3 * DAY);
				await u.root.finishInProgressScheduledFunctions();
			}
			expect((await checkIns(u))[0]?.status).toBe("expired");
			expect(sent("stress_experiment_ended")).toEqual([
				{ how: "lapsed", tried: false },
			]);
		}
	);

	it.each(["the kit removed", "memory off"])(
		"lapsed: %s, and the card no longer says which item",
		async (how) => {
			const u = await asNewUser();
			await cancelWelcome(u.root);
			const copy = await install(u);
			await shown(u, await answered(u));
			if (how === "memory off") {
				await u.t.mutation(api.preferences.update, {
					personalMemoryEnabled: false,
				});
			} else {
				await u.t.mutation(api.kits.install.uninstall, { installId: copy._id });
			}
			await u.root.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
			const [card] = await checkIns(u);
			expect(card.status).toBe("expired");
			expect(card.anchorItemId).toBeUndefined();
			expect(card.stressExperiment).not.toHaveProperty("installId");
			expect(sent("stress_experiment_ended")).toEqual([
				{ how: "lapsed", tried: false },
			]);
		}
	);
});
