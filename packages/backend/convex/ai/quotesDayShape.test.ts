// @vitest-environment edge-runtime
/**
 * The daily quote meets the user where their day is (#1105). Driven through
 * the distiller's action, `generateForUser`, as the nightly cron calls it,
 * with the model the only stand-in: what is asserted is the prompt the model
 * got. Memory is seeded as rows (no extraction run), and the gate decides
 * what of it shapes the day.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { EventAsked } from "../followUps/anchors";
import { eventExpiresAt } from "../memory/eventPolicy";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, ragMock } from "../test/mocks.helpers";
import { dailyAngleSeed } from "./quotesQuality";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../rag", () => ragMock({}));

const model = vi.hoisted(() => ({
	prompts: [] as { system: string; user: string }[],
}));
vi.mock("./providers/anthropic", async (orig) => ({
	...(await orig<typeof import("./providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (req: {
				messages: { content: string }[];
				system?: unknown;
			}) => {
				model.prompts.push({
					system: typeof req.system === "string" ? req.system : "",
					user: req.messages[0].content,
				});
				return {
					content: [
						{
							text: '{"seeds":["a"],"title":"Quiet Ground","quote":"You can stand in the weather and still be the one who stays."}',
							type: "text",
						},
					],
					id: "msg_1",
					usage: { input_tokens: 900, output_tokens: 40 },
				};
			},
		},
	}),
}));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The quote's date, Monday 14 December 2026, as the cron passes it. */
const DATE = "2026-12-14";
/** Just after midnight UTC: when the nightly cron makes it. */
const CRON = Date.UTC(2026, 11, 14, 0, 5);

const TODAY = "2026-12-14";
const TOMORROW = "2026-12-15";
const YESTERDAY = "2026-12-13";

/** What each day-shape reads as in the prompt. */
const SHAPE = {
	after_big: "the day after something big",
	after_good: "the day after something went well",
	after_hard: "the day after something was hard",
	after_lighter: "the day after something felt lighter",
	after_tender: "the day after a tender day",
	building_today: "a day they've been building up to",
	building_tomorrow: "the day before one they've been building up to",
	heavy_time: "a time that tends to sit heavy",
	tender_today: "a day that may sit tender",
	tender_tomorrow: "the day before one that may sit tender",
} as const;
type Shape = keyof typeof SHAPE;

/** The day's own lens: what a quote gets when its day has no shape. */
const RANDOM_LENS = `Enter through the lens of: ${dailyAngleSeed(DATE)}, use this as a poetic entry point, not a literal theme`;

let user: SeededUser;
let session: Id<"sessions">;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(CRON);
	model.prompts = [];
	user = await asNewUser();
	await setNotifications({ timezone: "Europe/London" });
	// A recent session: who gets a personal quote is unchanged.
	session = await seedSession(user.root, user.profileId, {
		createdAt: CRON - 2 * DAY,
		state: "completed",
	});
	await seedMetadata(user.root, session, user.profileId);
});

afterEach(() => {
	vi.useRealTimers();
});

async function preferences(patch: (p: Doc<"preferences">) => object) {
	await user.root.run(async (ctx) => {
		const p = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!p) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", p._id, patch(p));
	});
}

const setNotifications = (
	notifications: Partial<Doc<"preferences">["notifications"]>
) =>
	preferences((p) => ({
		notifications: { ...p.notifications, ...notifications },
	}));

const setMemory = (on: boolean) =>
	preferences(() => ({ personalMemoryEnabled: on }));

type ItemFields = Partial<Doc<"memory_items">>;

/** A told upcoming event, kept as extraction would keep it. */
const keepEvent = (date: string, fields: ItemFields = {}) => {
	const event = { date, name: "your audition", ...fields.event };
	return user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: CRON - DAY,
			emotionalProfileId: user.profileId,
			expiresAt: eventExpiresAt(event),
			importance: 0.8,
			lastSeenAt: CRON - DAY,
			latest: true,
			origin: "stated",
			quote: "My audition is coming up",
			sessionId: session,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text: `They have an audition on ${date}.`,
			type: "upcoming_event",
			version: 1,
			...fields,
			event,
		})
	);
};

/** An anticipated moment on Mondays, seen on three, the last a week ago. */
const keepMoment = (fields: ItemFields = {}) =>
	user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: CRON - DAY,
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: CRON - 7 * DAY,
			latest: true,
			moment: { every: "week", on: 1, part: "morning" },
			origin: "inferred",
			seenOn: ["2026-11-23", "2026-11-30", "2026-12-07"],
			sessionId: session,
			sightings: 3,
			source: { kind: "session" },
			status: "suggested",
			text: "Monday mornings tend to weigh on them.",
			type: "anticipated_moment",
			version: 1,
			...fields,
		})
	);

/** A follow-up they answered, by default yesterday afternoon in London. */
const answerCard = (fields: Partial<Doc<"follow_up_cards">> = {}) =>
	user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How are you sitting with it now?",
			createdAt: CRON - 2 * DAY,
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			resolvedAt: Date.UTC(2026, 11, 13, 15),
			sessionId: session,
			status: "resolved",
			tier: "standard",
			userResponse: "heavier",
			workflowId: "wf_1" as never,
			...fields,
		})
	);

/** Forget an item, as `forgetItems` marks it. */
const forget = (id: Id<"memory_items">) =>
	user.root.run(async (ctx) => {
		const forgetId = await ctx.db.insert("memory_forgets", {
			createdAt: CRON,
			emotionalProfileId: user.profileId,
			itemIds: [id],
			purgeAt: CRON + 7 * DAY,
			sessionIds: [],
			text: "the audition",
		});
		await ctx.db.patch("memory_items", id, { forgetId });
	});

/** Make the day's quote, as the cron does, and return the prompt it sent. */
async function quotePrompt(date = DATE) {
	model.prompts = [];
	await user.root.action(internal.ai.quotesDistiller.generateForUser, {
		date,
		emotionalProfileId: user.profileId,
		preferredThemes: [],
	});
	expect(model.prompts).toHaveLength(1);
	return model.prompts[0];
}

/** The prompt's entry line: where the quote comes in from. */
async function entryLine(date = DATE) {
	const { system } = await quotePrompt(date);
	const line = system.split("\n").find((l) => l.startsWith("- Enter through"));
	return line?.slice(2) ?? "";
}

const expectShape = async (shape: Shape) => {
	const line = await entryLine();
	expect(line).toContain(SHAPE[shape]);
	expect(line).not.toContain("lens of");
};

describe("the daily quote's day-shape (#1105)", () => {
	it("a told event today replaces the day's random lens", async () => {
		expect(await entryLine()).toBe(RANDOM_LENS);
		await keepEvent(TODAY);
		await expectShape("building_today");
	});

	it("keeps the random lens on a day nothing shapes", async () => {
		// Too far either side, and a follow-up answered two days back.
		await keepEvent("2026-12-16");
		await keepEvent("2026-12-12");
		await answerCard({ resolvedAt: Date.UTC(2026, 11, 12, 15) });
		expect(await entryLine()).toBe(RANDOM_LENS);
	});

	// Each rung, with every lower rung present too, wins.
	const rungs: [string, Shape, () => Promise<unknown>][] = [
		["a told event today", "building_today", () => keepEvent(TODAY)],
		["an anticipated moment that day", "heavy_time", () => keepMoment()],
		["a told event tomorrow", "building_tomorrow", () => keepEvent(TOMORROW)],
		["a told event yesterday", "after_big", () => keepEvent(YESTERDAY)],
		["yesterday's follow-up answer", "after_hard", () => answerCard()],
	];
	it.each(rungs.map(([name, shape], i) => ({ i, name, shape })))(
		"$name comes before everything below it",
		async ({ i, shape }) => {
			for (const [, , seed] of rungs.slice(i)) {
				await seed();
			}
			await expectShape(shape);
		}
	);

	it("puts no item's words, name, quote, tool or day in the prompt", async () => {
		const words = [
			"Vantablack",
			"Marisol",
			"Quillfeather",
			"Okonkwo",
			"zephyrwalk",
			"December",
			"Monday",
			TODAY,
			TOMORROW,
			YESTERDAY,
		];
		const tool = await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: CRON - DAY,
				emotionalProfileId: user.profileId,
				importance: 0.7,
				lastSeenAt: CRON - DAY,
				latest: true,
				origin: "stated",
				quote: "the zephyrwalk with Okonkwo helped",
				sessionId: session,
				sightings: 1,
				source: { kind: "session" },
				status: "suggested",
				text: "A zephyrwalk with Okonkwo helps them.",
				tool: { name: "your zephyrwalk", steps: [], whenToUse: "Mondays" },
				type: "tool",
				version: 1,
			})
		);
		for (const date of [TODAY, TOMORROW, YESTERDAY]) {
			await keepEvent(date, {
				event: { date, name: "the Vantablack audition with Marisol" },
				quote: `My Vantablack audition with Marisol is on Monday ${date}`,
				text: `They have the Vantablack audition with Marisol on Monday 14 December ${date}.`,
			});
		}
		await keepMoment({
			quote: "Quillfeather Mondays get to me",
			text: "Quillfeather Mondays in December tend to weigh on them.",
		});
		await answerCard({
			anchorItemId: tool,
			anchorKind: "tool",
			anchorQuestion: "Did the zephyrwalk with Okonkwo help?",
		});
		const { system, user: userPrompt } = await quotePrompt();
		expect(system).toContain(SHAPE.building_today);
		for (const word of words) {
			expect(system).not.toContain(word);
			expect(userPrompt).not.toContain(word);
		}
	});
});

describe("whose today", () => {
	it("is the user's calendar day, not UTC's: Auckland's quote is for their 15th", async () => {
		// The 14th's quote shows from 13:00 on their 14th to 13:00 on their
		// 15th: most of it, and their morning, on the 15th.
		await setNotifications({ timezone: "Pacific/Auckland" });
		await keepEvent(TOMORROW);
		await expectShape("building_today");
	});

	it("in Los Angeles, made at 16:05 on their 13th, it is still for their 14th", async () => {
		await setNotifications({ timezone: "America/Los_Angeles" });
		await keepEvent(YESTERDAY);
		await expectShape("after_big");
	});

	it("with the push on, is the day it is handed to them: Tokyo's 08:00 push lands on their 15th", async () => {
		await setNotifications({ timezone: "Asia/Tokyo" });
		await keepEvent(TOMORROW);
		await expectShape("building_tomorrow");
		await setNotifications({
			dailyQuote: { enabled: true, slot: "morning" },
		});
		await expectShape("building_today");
		// An evening push lands on their 14th.
		await setNotifications({
			dailyQuote: { enabled: true, slot: "evening" },
		});
		await expectShape("building_tomorrow");
	});

	it("reads yesterday's answer by their calendar", async () => {
		// 09:00 UTC on the 13th: the 13th in London, the 13th's evening in
		// Auckland, whose quote is for the 15th.
		await answerCard({ resolvedAt: Date.UTC(2026, 11, 13, 9) });
		await expectShape("after_hard");
		await setNotifications({ timezone: "Pacific/Auckland" });
		expect(await entryLine()).toBe(RANDOM_LENS);
		// 23:00 UTC on the 13th is noon on Auckland's 14th: their yesterday.
		await answerCard({ resolvedAt: Date.UTC(2026, 11, 13, 23) });
		await expectShape("after_hard");
	});
});

describe("the gate decides", () => {
	it.each<[string, () => Promise<unknown>]>([
		["forgotten", async () => forget(await keepEvent(TODAY))],
		["declined", () => keepEvent(TODAY, { status: "declined" })],
		[
			"inferred, not told",
			() => keepEvent(TODAY, { origin: "inferred", quote: undefined }),
		],
		["an older version", () => keepEvent(TODAY, { latest: false })],
		["expired", () => keepEvent(TODAY, { expiresAt: CRON - HOUR })],
		[
			"from a crisis session",
			async () => {
				const crisis = await seedSession(user.root, user.profileId, {
					safeguardLevel: "crisis",
					state: "completed",
				});
				await keepEvent(TODAY, { sessionId: crisis });
			},
		],
		[
			"kept before memory was turned back on",
			async () => {
				await keepEvent(TODAY);
				await preferences(() => ({ personalMemoryResumedAt: CRON - HOUR }));
			},
		],
		[
			"a moment seen on two days",
			() => keepMoment({ seenOn: ["2026-11-30", "2026-12-07"], sightings: 2 }),
		],
		[
			"a moment not seen for months",
			() => keepMoment({ seenOn: ["2026-08-03", "2026-08-10", "2026-08-17"] }),
		],
		["a moment they declined", () => keepMoment({ status: "declined" })],
	])("an item %s shapes nothing", async (_name, seed) => {
		await seed();
		expect(await entryLine()).toBe(RANDOM_LENS);
	});

	it("with personal memory off, the prompt is exactly what it was", async () => {
		const before = await quotePrompt();
		await keepEvent(TODAY);
		await keepMoment();
		await answerCard();
		await setMemory(false);
		expect(await quotePrompt()).toEqual(before);
	});

	it("without recent sessions, no quote is made at all", async () => {
		await user.root.run((ctx) => ctx.db.delete("sessions", session));
		await keepEvent(TODAY);
		await user.root.action(internal.ai.quotesDistiller.generateForUser, {
			date: DATE,
			emotionalProfileId: user.profileId,
			preferredThemes: [],
		});
		expect(model.prompts).toEqual([]);
	});
});

describe("a day that touches their care", () => {
	it("gets gentleness, never courage: a funeral today", async () => {
		await keepEvent(TODAY);
		await keepEvent(TODAY, {
			event: { date: TODAY, name: "your grandmother's funeral" },
			quote: "The funeral is on Monday",
			text: "Their grandmother's funeral is on Monday.",
		});
		await expectShape("tender_today");
	});

	it("a scan tomorrow is tender too", async () => {
		await keepEvent(TOMORROW, {
			event: { date: TOMORROW, name: "your scan" },
			text: "They have a scan at the hospital on Tuesday.",
		});
		await expectShape("tender_tomorrow");
	});

	it("an operation yesterday stays tender, even when they said it went well", async () => {
		const card = await answerCard({ userResponse: "lighter" });
		await keepEvent(YESTERDAY, {
			askedAfter: {
				answer: "went_well",
				at: CRON - HOUR,
				cardId: card,
				date: YESTERDAY,
			},
			event: { date: YESTERDAY, name: "your knee surgery" },
			text: "They have knee surgery on Sunday.",
		});
		await expectShape("after_tender");
	});
});

describe("the day after", () => {
	it("an answer about an operation stays tender after its day has passed", async () => {
		const id = await keepEvent("2026-12-10", {
			event: { date: "2026-12-10", name: "your knee surgery" },
			quote: "My knee surgery is on Thursday",
			text: "They have knee surgery on 2026-12-10.",
		});
		await answerCard({
			anchorItemId: id,
			anchorKind: "event",
			userResponse: "lighter",
		});
		await expectShape("after_tender");
	});

	it("finds yesterday's answer on an old card behind twenty newer ones", async () => {
		for (let i = 0; i < 20; i++) {
			await answerCard({
				createdAt: CRON - DAY + i,
				resolvedAt: Date.UTC(2026, 11, 11, 12),
				userResponse: "still_here",
			});
		}
		await answerCard({ createdAt: CRON - 6 * DAY, userResponse: "lighter" });
		await expectShape("after_lighter");
	});

	it("an event told only in a Talk at elevated, whose words stay private, shapes nothing", async () => {
		const talk = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			safeguardLevel: "elevated",
			state: "completed",
		});
		await keepEvent(TODAY, { sessionId: talk });
		expect(await entryLine()).toBe(RANDOM_LENS);
	});

	it.each<[EventAsked["answer"], Shape]>([
		["went_well", "after_good"],
		["mixed", "after_big"],
		["was_hard", "after_hard"],
	])(
		"an event they said %s about shapes the day after",
		async (answer, shape) => {
			const card = await answerCard({ userResponse: "lighter" });
			await keepEvent(YESTERDAY, {
				askedAfter: {
					answer,
					at: CRON - HOUR,
					cardId: card,
					date: YESTERDAY,
				},
			});
			await expectShape(shape);
		}
	);

	it.each<[NonNullable<Doc<"follow_up_cards">["userResponse"]>, Shape]>([
		["lighter", "after_lighter"],
		["processed", "after_lighter"],
		["heavier", "after_hard"],
	])("a follow-up answered %s yesterday", async (userResponse, shape) => {
		await answerCard({ userResponse });
		await expectShape(shape);
	});

	it.each<[string, () => Promise<unknown>]>([
		["still sitting with it", () => answerCard({ userResponse: "still_here" })],
		["on an acute card", () => answerCard({ tier: "acute" })],
		[
			"on an escalation-derived card",
			() => answerCard({ escalationDerived: true }),
		],
		[
			"about a crisis session",
			async () => {
				const crisis = await seedSession(user.root, user.profileId, {
					safeguardLevel: "crisis",
					state: "completed",
				});
				await answerCard({ sessionId: crisis });
			},
		],
		[
			"about a session they didn't keep",
			async () => {
				const unkept = await seedSession(user.root, user.profileId, {
					kept: false,
					state: "completed",
				});
				await answerCard({ sessionId: unkept });
			},
		],
		[
			"anchored on something they forgot",
			async () => {
				const id = await keepEvent("2026-12-10");
				await forget(id);
				await answerCard({ anchorItemId: id, anchorKind: "event" });
			},
		],
		[
			"anchored on something forgotten and since purged",
			async () => {
				const id = await keepEvent("2026-12-10");
				await answerCard({ anchorItemId: id, anchorKind: "event" });
				await user.root.run((ctx) => ctx.db.delete("memory_items", id));
			},
		],
	])("an answer %s shapes nothing", async (_name, seed) => {
		await seed();
		expect(await entryLine()).toBe(RANDOM_LENS);
	});
});
