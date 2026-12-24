// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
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
			create: (req: { messages: { content: string }[]; system?: unknown }) => {
				model.prompts.push({
					system: typeof req.system === "string" ? req.system : "",
					user: req.messages[0].content,
				});
				return Promise.resolve({
					content: [
						{
							text: '{"seeds":["a"],"title":"Quiet Ground","quote":"You can stand in the weather and still be the one who stays."}',
							type: "text",
						},
					],
					id: "msg_1",
					usage: { input_tokens: 900, output_tokens: 40 },
				});
			},
		},
	}),
}));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const DATE = "2026-12-14";
const CRON = Date.UTC(2026, 11, 14, 0, 5);

const TODAY = "2026-12-14";
const TOMORROW = "2026-12-15";
const YESTERDAY = "2026-12-13";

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

const RANDOM_LENS = `Enter through the lens of: ${dailyAngleSeed(DATE)}, use this as a poetic entry point, not a literal theme`;

let user: SeededUser;
let session: Id<"sessions">;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(CRON);
	model.prompts = [];
	user = await asNewUser();
	await setNotifications({ timezone: "Europe/London" });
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

async function entryLine(date = DATE) {
	const { system } = await quotePrompt(date);
	const line = system.split("\n").find((l) => l.startsWith("- Enter through"));
	return line?.slice(2) ?? "";
}

describe("the daily quote's day-shape (#1105)", () => {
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
});

describe("the day after", () => {
	it("an event told only in a Talk at elevated, whose words stay private, shapes nothing", async () => {
		const talk = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			safeguardLevel: "elevated",
			state: "completed",
		});
		await keepEvent(TODAY, { sessionId: talk });
		expect(await entryLine()).toBe(RANDOM_LENS);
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
