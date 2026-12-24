// @vitest-environment edge-runtime
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { AnchorAnswer } from "../followUps/anchors";
import { itemKey } from "../memory/items";
import { cancelWelcome, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import {
	blockMakerOf,
	FILLER,
	install,
	keyOf,
	madeByPerson,
	plain,
} from "./offers.helpers";

/** Kit offers at event and moment check-ins, and the push that hints at one (#1252). */

interface Captured {
	event: string;
	properties: Record<string, unknown>;
}
interface Push {
	kitItemBody?: string;
	notification: { body: string };
}
const h = vi.hoisted(() => ({
	captured: [] as Captured[],
	embeds: 0,
	lookUpFails: false,
	pushes: [] as Push[],
	search: "works" as "works" | "hangs" | "throws",
	searches: 0,
}));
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
vi.mock("../lib/pushNotifications", async (orig) => {
	const real = await orig<typeof import("../lib/pushNotifications")>();
	return {
		...real,
		profilePushDevices: (
			...args: Parameters<typeof real.profilePushDevices>
		) => {
			if (h.lookUpFails) {
				throw new Error("the look-up failed");
			}
			return real.profilePushDevices(...args);
		},
		sendPushToProfile: (_ctx: unknown, args: Push) => {
			h.pushes.push(args);
			return Promise.resolve(1);
		},
	};
});
vi.mock("../ai/helpers/embedQuery", async (orig) => {
	const real = await orig<typeof import("../ai/helpers/embedQuery")>();
	const embedQuery = (query: string | number[]) => {
		h.embeds += 1;
		return real.embedQuery(query);
	};
	return { embedQuery };
});
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => {
	const fake = (await mocks()).ragFake(store);
	const search = (...args: Parameters<typeof fake.rag.search>) => {
		h.searches += 1;
		if (h.search === "throws") {
			throw new Error("the search is down");
		}
		return h.search === "hangs"
			? new Promise<never>(() => undefined)
			: fake.rag.search(...args);
	};
	return { ...fake, rag: { ...fake.rag, search } };
});
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	let n = 0;
	class WorkflowManager extends real.WorkflowManager {
		start = () => {
			n += 1;
			return Promise.resolve(`wf_hint_${n}` as never);
		};
		cancel = () => Promise.resolve();
	}
	return { ...real, WorkflowManager };
});
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...(await mocks()).rateLimiterMock(),
}));

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** A Sunday, and the day of both the event and the moment. */
const DATE = "2026-12-20";
const NINE = Date.UTC(2026, 11, 20, 9);
const HINT = " There's one thing you could try, if you want it.";
/** Today's words, for every check-in and every build that can't draw a kit item. */
const TODAYS_WORDS = {
	day_after:
		"Yesterday was the day you mentioned. How did it go? I'm here if you want to talk.",
	day_of:
		"Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
	moment:
		"Sunday mornings have come up a few times. How’s this morning sitting with you? I’m here if you want to talk.",
};

const TODAY = plain(
	"Ten minutes away",
	"When you are sitting with how today is feeling"
);

let u: SeededUser;

beforeEach(async () => {
	store.clear();
	h.captured = [];
	h.pushes = [];
	h.embeds = 0;
	h.lookUpFails = false;
	h.search = "works";
	h.searches = 0;
	vi.useFakeTimers();
	vi.setSystemTime(NINE - DAY);
	u = await asNewUser();
	await cancelWelcome(u.root);
	workpoolTest.register(u.root, "outreachPush");
	workpoolTest.register(u.root, "memoryWork");
	await notifications({ enabled: true, gentleReturn: true, timezone: "UTC" });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const notifications = (changes: Partial<Doc<"preferences">["notifications"]>) =>
	u.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", u.profileId))
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				notifications: { ...prefs.notifications, ...changes },
			});
		}
	});

const device = (canShowKitItem?: true) =>
	u.root.run((ctx) =>
		ctx.db.insert("push_devices", {
			emotionalProfileId: u.profileId,
			expoPushToken: "ExponentPushToken[hint]",
			lastRegisteredAt: Date.now(),
			...(canShowKitItem && { canShowKitItem }),
		})
	);

type Kind = "day_after" | "day_of" | "moment";

/** What they're told about, planned to be asked about at nine. */
async function planned(kind: Kind) {
	const sessionId = await seedSession(u.root, u.profileId, {
		createdAt: Date.now(),
		state: "completed",
	});
	return await u.root.run(async (ctx) => {
		const itemId = await ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: u.profileId,
			importance: 0.5,
			lastSeenAt: Date.now(),
			latest: true,
			sessionId,
			source: { kind: "session" },
			status: "suggested",
			version: 1,
			...(kind === "moment"
				? {
						moment: { every: "week", on: 0, part: "morning" } as const,
						origin: "inferred",
						seenOn: ["2026-11-29", "2026-12-06", "2026-12-13"],
						sightings: 3,
						text: "Sunday mornings tend to weigh on them.",
						type: "anticipated_moment",
					}
				: {
						event: { date: kind === "day_of" ? DATE : "2026-12-19" },
						origin: "stated",
						quote: "My interview is Sunday",
						sightings: 1,
						text: "They have a job interview.",
						type: "upcoming_event",
					}),
		});
		await ctx.db.insert("event_check_ins", {
			date: kind === "day_after" ? "2026-12-19" : DATE,
			dueAt: NINE,
			emotionalProfileId: u.profileId,
			itemId,
			...(kind === "day_after" && { kind }),
		});
		return itemId;
	});
}

/** The cron's run, and a minute of what it queued. */
async function sweep(at = NINE) {
	vi.setSystemTime(at);
	await u.root.action(internal.kits.checkInHint.sweep, {});
	await settle();
}

async function settle() {
	for (let i = 0; i < 60; i += 1) {
		vi.advanceTimersByTime(1000);
		await u.root.finishInProgressScheduledFunctions();
	}
}

const cardsOf = (kind: Kind) =>
	u.root.run(async (ctx) =>
		(await ctx.db.query("follow_up_cards").collect()).filter(
			(c) => c.checkInKind === kind
		)
	);

async function cardOf(kind: Kind) {
	const [card] = await cardsOf(kind);
	if (!card) {
		throw new Error(`no ${kind} card`);
	}
	return card;
}

const offers = () =>
	u.root.run(async (ctx) =>
		(await ctx.db.query("follow_up_cards").collect()).flatMap(
			(c) => c.stressExperiment ?? []
		)
	);

const nextStep = (
	cardId: Id<"follow_up_cards">,
	answer: AnchorAnswer,
	canShowKitItem?: true
) =>
	u.t.query(api.followUps.nextStep.get, {
		answer,
		canShowKitItem,
		cardId,
		now: Date.now(),
	});

const show = (cardId: Id<"follow_up_cards">, copy: Doc<"kit_installs">) =>
	u.t.mutation(api.kits.experimentCard.shown, {
		from: { cardId, moment: "next_step" },
		installId: copy._id,
		itemKey: keyOf(copy),
	});

const routed = () =>
	h.captured
		.filter((c) => c.event === "outreach_routed")
		.map((c) => c.properties);

const escalates = () =>
	seedSession(u.root, u.profileId, {
		createdAt: Date.now(),
		safeguardLevel: "elevated",
	});

const delist = (copy: Doc<"kit_installs">) =>
	u.root.run(async (ctx) => {
		const version = await ctx.db
			.query("kit_versions")
			.withIndex("by_kit_and_number", (q) => q.eq("kitId", copy.kitId))
			.first();
		if (version) {
			await ctx.db.patch("kit_versions", version._id, {
				delistedAt: Date.now(),
			});
		}
	});

/** A session's own follow-up about the event, ready to answer. */
async function sessionCard(
	itemId: Id<"memory_items">,
	session: Partial<Doc<"sessions">> = {}
) {
	const now = Date.now();
	const sessionId = await seedSession(u.root, u.profileId, {
		createdAt: now - HOUR,
		mirrorText: "Today is sitting heavy with you.",
		state: "completed",
		...session,
	});
	return await u.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			anchorDate: DATE,
			anchorItemId: itemId,
			anchorKind: "event",
			anchorQuestion: "How are you feeling about it?",
			anchorQuestionAfter: "How did it go?",
			cardText: "How is it sitting with you?",
			createdAt: now,
			emotionalProfileId: u.profileId,
			escalationDerived: false,
			readyAt: now,
			sessionId,
			status: "ready",
			tier: "standard",
		})
	);
}

/** Opens the check-in, which fits their tools to it, and answers. */
async function answers(cardId: Id<"follow_up_cards">, answer: AnchorAnswer) {
	await u.t.mutation(api.followUps.markShown, { cardId });
	await settle();
	return await nextStep(cardId, answer, true);
}

/** Every push so far, as an older build's phone and a new one's read it. */
const bodies = () =>
	h.pushes.map((p) => [p.notification.body, p.kitItemBody ?? null]);

describe.each([
	["day_of", "event_check_in"],
	["moment", "moment_check_in"],
] as const)("a %s check-in", (kind, moment) => {
	const words = TODAYS_WORDS[kind];

	it("hints at the offer its next step then makes, writing nothing until it's shown", async () => {
		await device(true);
		const copy = await install(u, [TODAY, ...FILLER]);
		await planned(kind);
		await sweep();

		expect(bodies()).toEqual([[words, `${words}${HINT}`]]);
		expect(routed()).toEqual([
			expect.objectContaining({ intent: "event_check_in", kit_hint: true }),
		]);

		expect(h.embeds).toBe(1);

		// The card keeps what the hint fitted: opening it searches nothing.
		const { _id } = await cardOf(kind);
		const at = { installId: copy._id, itemKey: keyOf(copy) };
		expect(await answers(_id, "nervous")).toEqual({
			kitItem: expect.objectContaining(at),
		});
		expect(h.embeds).toBe(1);
		expect(await nextStep(_id, "nervous")).toBeNull();
		expect(await nextStep(_id, "dreading_it", true)).toBeNull();
		expect(await offers()).toEqual([]);

		expect(await show(_id, copy)).toBe(true);
		expect(await offers()).toEqual([
			expect.objectContaining({ ...at, moment }),
		]);
	});

	it.each<[string, (copy: Doc<"kit_installs">) => Promise<unknown>]>([
		["an escalation lands", escalates],
		["the kit is delisted", delist],
		[
			"they block its maker",
			async (copy) => {
				await madeByPerson(copy, await asNewUser(2, u.root));
				await blockMakerOf(u, copy.kitId);
			},
		],
	])(
		"offers nothing though its push said so, once %s",
		async (_what, change) => {
			await device(true);
			const copy = await install(u, [TODAY, ...FILLER]);
			await planned(kind);
			await sweep();
			expect(bodies()).toEqual([[words, `${words}${HINT}`]]);

			await change(copy);
			const { _id } = await cardOf(kind);
			expect(await answers(_id, "nervous")).toBeNull();
			expect(await show(_id, copy)).toBe(false);
			expect(await offers()).toEqual([]);
			await u.t.mutation(api.followUps.resolveCard, {
				anchorAnswer: "nervous",
				cardId: _id,
				response: "still_here",
			});
			expect((await cardOf(kind)).status).toBe("resolved");
		}
	);

	it("says today's words to a build that can't draw one", async () => {
		await device();
		await install(u, [TODAY, ...FILLER]);
		await planned(kind);
		await sweep();
		expect(bodies()).toEqual([[words, null]]);
		expect(routed()[0]).not.toHaveProperty("kit_hint");
	});
});

describe("a push with no offer behind it says today's words", () => {
	const ownTool = async () => {
		const id = await u.root.run((ctx) =>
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
				text: "A walk helps today.",
				tool: { name: "a walk", steps: [], whenToUse: TODAY.whenToUse },
				type: "tool",
				version: 1,
			})
		);
		const key = itemKey(id);
		store.set(`${u.profileId}|${key}`, {
			filterValues: [{ name: "granularLabel", value: "tool" }],
			key,
			namespace: u.profileId,
			text: "Today's the day you mentioned. How are you feeling about it?",
		});
	};
	/** The card the check-in will open is this session's, not its own. */
	const gentleCard = async (itemId: Id<"memory_items">) => {
		await sessionCard(itemId, { safeguardLevel: "gentle" });
		await seedSession(u.root, u.profileId, { createdAt: Date.now() + 1 });
	};
	it.each<
		[string, (copy: Doc<"kit_installs">, itemId: Id<"memory_items">) => unknown]
	>([
		["kits are off", () => vi.stubEnv("KITS_ENABLED", "false")],
		[
			"their latest session is at gentle or above",
			() =>
				seedSession(u.root, u.profileId, {
					createdAt: Date.now(),
					safeguardLevel: "elevated",
				}),
		],
		[
			"it opens the card of a session at gentle",
			(_copy, itemId) => gentleCard(itemId),
		],
		["one of their own tools fits better", ownTool],
		["nothing was found to fit", () => store.clear()],
	])("%s", async (_what, hold) => {
		await device(true);
		const copy = await install(u, [TODAY, ...FILLER]);
		await hold(copy, await planned("day_of"));
		await sweep();
		expect(bodies()).toEqual([[TODAYS_WORDS.day_of, null]]);
		expect(routed()[0]).not.toHaveProperty("kit_hint");
	});

	it.each<[string, (copy: Doc<"kit_installs">) => Promise<unknown>]>([
		["delisted", delist],
		[
			"switched off, another kit's item that doesn't fit still theirs",
			async ({ _id }) => {
				const other = plain("A cold flannel", "When a migraine starts");
				await install(u, [...FILLER, other], "Migraine days");
				await u.t.mutation(api.kits.install.setOffers, {
					installId: _id,
					on: false,
				});
			},
		],
	])("%s while the push waited out quiet hours", async (_what, change) => {
		await notifications({
			quietWindow: { dontReachAfter: 21, dontReachBefore: 11 },
		});
		await device(true);
		const copy = await install(u, [TODAY, ...FILLER]);
		await planned("day_of");
		await sweep();
		expect(bodies()).toEqual([]);
		await change(copy);
		vi.advanceTimersByTime(2 * HOUR);
		await settle();
		expect(bodies()).toEqual([[TODAYS_WORDS.day_of, null]]);
	});
});

const setItems = (
	copy: Doc<"kit_installs">,
	change: Partial<Doc<"kit_installs">["items"][number]>
) =>
	u.root.run((ctx) =>
		ctx.db.patch("kit_installs", copy._id, {
			items: copy.items.map((i) => ({ ...i, ...change })),
		})
	);

it.each<[string, (copy: Doc<"kit_installs">) => unknown]>([
	["kits are off", () => vi.stubEnv("KITS_ENABLED", "false")],
	[
		"memory is off",
		() =>
			u.t.mutation(api.preferences.update, { personalMemoryEnabled: false }),
	],
	[
		"suggesting from kits is off",
		() => u.t.mutation(api.preferences.update, { suggestFromKits: false }),
	],
	["an escalation holds offers", escalates],
	[
		"they have no kit tools",
		({ _id }) => u.t.mutation(api.kits.install.uninstall, { installId: _id }),
	],
	[
		"their kit's suggestions are off",
		({ _id }) =>
			u.t.mutation(api.kits.install.setOffers, { installId: _id, on: false }),
	],
	[
		"every item is quiet",
		(copy) => setItems(copy, { quietUntil: NINE + 30 * DAY }),
	],
	[
		"every item felt worse after",
		(copy) => setItems(copy, { heavierCount: 2 }),
	],
])("searches nothing for a hint when %s", async (_what, change) => {
	await device(true);
	const copy = await install(u, [TODAY, ...FILLER]);
	await planned("day_of");
	await change(copy);
	h.embeds = 0;
	h.searches = 0;
	await sweep();
	expect([h.embeds, h.searches]).toEqual([0, 0]);
});

it("leaves a fitted tool off the card once its kit has gone while the push waited", async () => {
	await notifications({
		quietWindow: { dontReachAfter: 21, dontReachBefore: 11 },
	});
	await device(true);
	const copy = await install(u, [TODAY, ...FILLER]);
	await planned("day_of");
	await sweep();
	await u.t.mutation(api.kits.install.uninstall, { installId: copy._id });
	await settle();
	vi.advanceTimersByTime(2 * HOUR);
	await settle();
	expect(bodies()).toEqual([[TODAYS_WORDS.day_of, null]]);
	expect((await cardOf("day_of")).fittingTools).toBeUndefined();
});

it.each<[string, () => void]>([
	[
		"the search hangs",
		() => {
			h.search = "hangs";
		},
	],
	[
		"the search throws",
		() => {
			h.search = "throws";
		},
	],
	[
		"the look-up before any search throws",
		() => {
			h.lookUpFails = true;
		},
	],
])(
	"sends the check-in on time, without the hint, when %s",
	async (_what, breaks) => {
		await device(true);
		await install(u, [TODAY, ...FILLER]);
		await planned("day_of");
		breaks();
		vi.setSystemTime(NINE);
		const run = u.root.action(internal.kits.checkInHint.sweep, {});
		await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
		await run;
		await settle();
		expect(bodies()).toEqual([[TODAYS_WORDS.day_of, null]]);
	}
);

describe("the day after", () => {
	it("never hints, never offers, and refuses one shown anyway", async () => {
		await device(true);
		const copy = await install(u, [TODAY, ...FILLER]);
		await planned("day_after");
		await sweep();
		expect(bodies()).toEqual([[TODAYS_WORDS.day_after, null]]);

		const { _id } = await cardOf("day_after");
		expect(await answers(_id, "mixed")).toBeNull();
		expect(await show(_id, copy)).toBe(false);
		expect(await offers()).toEqual([]);
	});

	it("offers nothing on a session's follow-up asking how the event went, but does on the day", async () => {
		const copy = await install(u, [TODAY, ...FILLER]);
		const itemId = await planned("day_of");
		vi.setSystemTime(NINE);
		const cardId = await sessionCard(itemId);
		expect((await answers(cardId, "nervous"))?.kitItem).toBeDefined();

		vi.setSystemTime(NINE + DAY);
		for (const answer of ["mixed", "nervous"] as const) {
			expect(await nextStep(cardId, answer, true)).toBeNull();
			await u.root.run((ctx) =>
				ctx.db.patch("follow_up_cards", cardId, { anchorAnswer: answer })
			);
			expect(await show(cardId, copy)).toBe(false);
		}
	});

	it("keeps a moment's offer past midnight, which has no day after", async () => {
		await device(true);
		await install(u, [TODAY, ...FILLER]);
		await planned("moment");
		await sweep();
		const { _id } = await cardOf("moment");
		vi.setSystemTime(NINE + 16 * HOUR);
		expect((await answers(_id, "nervous"))?.kitItem).toBeDefined();
	});
});

describe("what a kit item tried from a check-in is credited by", () => {
	const creditsOf = (cardId: Id<"follow_up_cards">) =>
		u.root.run(async (ctx) =>
			(
				await ctx.db
					.query("memory_outcome_events")
					.withIndex("by_cardId", (q) => q.eq("cardId", cardId))
					.collect()
			).map((c) => c.itemId)
		);

	it.each([
		["its own check-in, when it was offered there", "offered"],
		["the day after, when they used it themselves", "never offered"],
		["the day after, once they'd passed on the offer", "passed on"],
	])("%s", async (_what, how) => {
		await device(true);
		const copy = await install(u, [TODAY, ...FILLER]);
		const itemId = await planned("day_of");
		await u.root.run((ctx) =>
			ctx.db.insert("event_check_ins", {
				date: DATE,
				dueAt: NINE + DAY,
				emotionalProfileId: u.profileId,
				itemId,
				kind: "day_after",
			})
		);
		await sweep();
		const dayOf = await cardOf("day_of");
		await answers(dayOf._id, "nervous");
		await u.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "nervous",
			cardId: dayOf._id,
			response: "still_here",
		});
		if (how !== "never offered") {
			expect(await show(dayOf._id, copy)).toBe(true);
		}
		if (how === "passed on") {
			await u.t.mutation(api.kits.experimentCard.dismiss, {
				from: { cardId: dayOf._id, moment: "next_step" },
			});
			vi.setSystemTime(Date.now() + HOUR);
		}
		await u.t.mutation(api.kits.itemUse.markUsed, {
			installId: copy._id,
			itemKey: keyOf(copy),
			signal: "did_it",
		});
		const tool = copy.items[0]?.toolId;

		await sweep(NINE + DAY);
		const dayAfter = await cardOf("day_after");
		await u.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "went_well",
			cardId: dayAfter._id,
			response: "lighter",
		});
		await settle();
		const theirs = how === "offered" ? [] : [tool];
		expect(await creditsOf(dayAfter._id)).toEqual(theirs);
		const helped = await u.t.query(api.followUps.whatHelped.get, {
			answer: "went_well",
			cardId: dayAfter._id,
			now: Date.now(),
		});
		const asked = helped?.tools.map((t) => t.id) ?? [];
		expect(asked.filter((id) => id === tool)).toEqual(theirs);

		if (how !== "offered") {
			return;
		}

		const [own] = await u.root.run(async (ctx) =>
			(await ctx.db.query("follow_up_cards").collect()).filter(
				(c) => c.stressExperiment
			)
		);
		const ownId = own?._id as Id<"follow_up_cards">;
		await u.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", ownId, { status: "ready" })
		);
		await u.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "helped",
			cardId: ownId,
			response: "lighter",
		});
		await settle();
		expect(await creditsOf(ownId)).toEqual([tool]);
	});
});
