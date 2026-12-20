// @vitest-environment edge-runtime
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { momentQuestion } from "../../memory/momentPolicy";
import { seedSession } from "../../test/fixtures.helpers";
import type { SeededUser } from "../../test/harness.helpers";
import { asNewUser } from "../../test/harness.helpers";
import {
	aggregatesMock,
	ragMock,
	revenuecatMock,
} from "../../test/mocks.helpers";
import { checkInLink } from "./appLinks";
import {
	ANSWER_BUTTONS,
	CHECKED_IN_ANCHORED,
	DECLINE_MOMENT_BUTTON,
	MOMENT_DECLINED,
	OPEN_XOLACE_BUTTON,
	REVEAL_BUTTON,
} from "./copy";
import {
	backend,
	configure,
	forgetCalls,
	linkChat,
	post,
	processSoon,
	STRANGER_CHAT,
	sent,
	setTelegram,
	stubTelegramEachTest,
} from "./telegram.helpers";

vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../revenuecat", () => revenuecatMock(() => false));
vi.mock("../../rag", () => ragMock());
vi.mock("../../lib/pushNotifications", () => ({
	sendPushToProfile: () => Promise.resolve(),
}));
const REPLY = "Thanks for checking in.";
vi.mock("../../ai/telegram/reply", () => ({ writeReply: async () => REPLY }));

stubTelegramEachTest();
afterEach(() => {
	vi.unstubAllEnvs();
});

// NOW is Friday 13 November 2026, midday UTC.
const TODAY = "2026-11-13";
const FRIDAY_EVENINGS = { every: "week", on: 5, part: "evening" } as const;
const FIRST_MESSAGE_ID = 101;
const DECLINE_DATA = /^d:[A-Za-z0-9_-]+$/;
// memory/checkIns' CHECK_IN_CONTENT and momentPolicy's MOMENT_TELEGRAM_CONTENT:
// importing them here runs before the mocks.
const CHECK_IN_CONTENT = {
	body: "Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
};
const MOMENT_TELEGRAM_CONTENT = {
	body: "Just checking in. I’m thinking of you, and I’m here if you want to talk.",
};
const DAY_AFTER_TELEGRAM_CONTENT = {
	body: "Yesterday was the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
};
const YESTERDAY = "2026-11-12";

async function linked() {
	const user = await asNewUser();
	backend(user.root);
	workpoolTest.register(user.root, "memoryWork");
	const secret = await configure(user.root);
	await setTelegram(user, { enabled: true, plan: "free" });
	await linkChat(user, secret);
	forgetCalls();
	return { secret, user };
}

async function tellItem(
	user: SeededUser,
	item: Partial<Doc<"memory_items">> &
		Pick<Doc<"memory_items">, "text" | "type">
) {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	return await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.8,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			version: 1,
			...item,
		})
	);
}

const interview = (user: SeededUser) =>
	tellItem(user, {
		event: { date: TODAY, name: "your interview" },
		quote: "my interview is on Friday",
		text: "They have a job interview.",
		type: "upcoming_event",
	});

const fridayEvenings = (user: SeededUser) =>
	tellItem(user, {
		moment: FRIDAY_EVENINGS,
		origin: "inferred",
		quote: "Friday evenings drag",
		seenOn: ["2026-10-30", "2026-11-06"],
		sightings: 3,
		text: "Friday evenings are hard for them.",
		type: "anticipated_moment",
	});

/** The check-in as production sends it: due now, then the sweep. */
async function checkIn(
	user: SeededUser,
	itemId: Id<"memory_items">,
	{ date = TODAY, kind }: { date?: string; kind?: "day_after" } = {}
) {
	await user.root.run((ctx) =>
		ctx.db.insert("event_check_ins", {
			date,
			dueAt: Date.now(),
			emotionalProfileId: user.profileId,
			itemId,
			...(kind && { kind }),
		})
	);
	await user.root.mutation(internal.memory.checkIns.sweep, {});
	await processSoon(user.root);
}

const cardsOf = (user: SeededUser) =>
	user.root.run((ctx) => ctx.db.query("follow_up_cards").collect());

async function onlyCard(user: SeededUser) {
	const [card, ...more] = await cardsOf(user);
	expect(more).toEqual([]);
	if (!card) {
		throw new Error("no card");
	}
	return card;
}

interface Button {
	callback_data?: string;
	text: string;
	url?: string;
}
const buttonsOf = (call: { params: Record<string, unknown> } | undefined) =>
	(
		call?.params.reply_markup as { inline_keyboard: Button[][] } | undefined
	)?.inline_keyboard.flat() ?? [];
const labels = (call: { params: Record<string, unknown> } | undefined) =>
	buttonsOf(call).map((b) => b.text);

function dataOf(call: { params: Record<string, unknown> } | undefined) {
	return (text: string) => {
		const data = buttonsOf(call).find((b) => b.text === text)?.callback_data;
		if (!data) {
			throw new Error(`no ${text} button`);
		}
		return data;
	};
}

let nextUpdate = 90_000;
async function tap(user: SeededUser, secret: string, data: string) {
	nextUpdate += 1;
	await post(
		user.root,
		{
			callback_query: {
				chat_instance: "1",
				data,
				from: { first_name: "Sam", id: STRANGER_CHAT, is_bot: false },
				id: `cb_${nextUpdate}`,
				message: {
					chat: { id: STRANGER_CHAT, type: "private" },
					date: 0,
					message_id: FIRST_MESSAGE_ID,
				},
			},
			update_id: nextUpdate,
		},
		secret
	);
	await processSoon(user.root);
}

describe("an event check-in on Telegram (#1249)", () => {
	it("goes like a check-in: answers until revealed, and Open Xolace on its card", async () => {
		const { user } = await linked();
		await checkIn(user, await interview(user));

		const card = await onlyCard(user);
		expect(card).toMatchObject({
			checkInKind: "day_of",
			origin: "event_check_in",
			status: "ready",
		});
		const [call] = sent("sendMessage");
		expect(call?.params.text).toBe(CHECK_IN_CONTENT.body);
		expect(labels(call)).toEqual([
			ANSWER_BUTTONS.lighter,
			ANSWER_BUTTONS.still_here,
			ANSWER_BUTTONS.heavier,
			REVEAL_BUTTON,
			OPEN_XOLACE_BUTTON,
		]);
		expect(buttonsOf(call).at(-1)?.url).toBe(checkInLink(card._id));
	});

	it("revealed, asks how they feel about the day with its answers, never It got moved", async () => {
		const { secret, user } = await linked();
		await checkIn(user, await interview(user));
		const [call] = sent("sendMessage");
		forgetCalls();

		await tap(user, secret, dataOf(call)(REVEAL_BUTTON));

		const [edit] = sent("editMessageText");
		const question =
			"Today's the day you mentioned. How are you feeling about it?";
		expect(edit?.params.text).toBe(`${CHECK_IN_CONTENT.body}\n\n${question}`);
		expect(labels(edit)).toEqual([
			"Steady enough",
			"Nervous",
			"Dreading it",
			OPEN_XOLACE_BUTTON,
		]);
		forgetCalls();

		await tap(user, secret, dataOf(edit)("Nervous"));

		expect(await onlyCard(user)).toMatchObject({
			anchorAnswer: "nervous",
			status: "resolved",
			userResponse: "still_here",
		});
		expect(sent("editMessageText").map((c) => c.params.text)).toEqual([
			CHECKED_IN_ANCHORED,
		]);
	});

	it("the morning after an unnamed event, asks How did it go? only once revealed", async () => {
		const { secret, user } = await linked();
		const itemId = await tellItem(user, {
			event: { date: YESTERDAY },
			quote: "it's tomorrow",
			text: "They have something hard on Thursday.",
			type: "upcoming_event",
		});
		await checkIn(user, itemId, { date: YESTERDAY, kind: "day_after" });
		expect(await onlyCard(user)).toMatchObject({ checkInKind: "day_after" });
		const [call] = sent("sendMessage");
		expect(call?.params.text).toBe(DAY_AFTER_TELEGRAM_CONTENT.body);
		forgetCalls();

		await tap(user, secret, dataOf(call)(REVEAL_BUTTON));

		const [edit] = sent("editMessageText");
		const text = String(edit?.params.text);
		expect(text.startsWith(`${DAY_AFTER_TELEGRAM_CONTENT.body}\n\n`)).toBe(
			true
		);
		expect(text.match(/How did it go\?/g)).toHaveLength(1);
	});

	it("on a moment, offers Don't check in about this before it is revealed", async () => {
		const { secret, user } = await linked();
		await checkIn(user, await fridayEvenings(user));
		const [call] = sent("sendMessage");
		expect(labels(call)).toEqual([
			ANSWER_BUTTONS.lighter,
			ANSWER_BUTTONS.still_here,
			ANSWER_BUTTONS.heavier,
			REVEAL_BUTTON,
			DECLINE_MOMENT_BUTTON,
			OPEN_XOLACE_BUTTON,
		]);
		expect(dataOf(call)(DECLINE_MOMENT_BUTTON)).toMatch(DECLINE_DATA);
		forgetCalls();

		await tap(user, secret, dataOf(call)(REVEAL_BUTTON));

		const [edit] = sent("editMessageText");
		// The question once, under a first line that names nothing.
		expect(call?.params.text).toBe(MOMENT_TELEGRAM_CONTENT.body);
		expect(edit?.params.text).toBe(
			`${MOMENT_TELEGRAM_CONTENT.body}\n\n${momentQuestion(FRIDAY_EVENINGS)}`
		);
		expect(labels(edit)).toEqual([
			"Steady enough",
			"Nervous",
			"Dreading it",
			DECLINE_MOMENT_BUTTON,
			OPEN_XOLACE_BUTTON,
		]);
	});

	it("declined from the chat, never checks in about the moment again and closes the card", async () => {
		const { secret, user } = await linked();
		const itemId = await fridayEvenings(user);
		await checkIn(user, itemId);
		const [call] = sent("sendMessage");
		forgetCalls();

		await tap(user, secret, dataOf(call)(DECLINE_MOMENT_BUTTON));

		expect(await onlyCard(user)).toMatchObject({
			status: "resolved",
			userResponse: "dismissed",
		});
		expect(
			await user.root.run((ctx) => ctx.db.get("memory_items", itemId))
		).toMatchObject({ status: "declined" });
		const edits = sent("editMessageText");
		expect(edits.map((c) => c.params.text)).toEqual([MOMENT_DECLINED]);
		expect(buttonsOf(edits[0])).toEqual([]);
		expect(sent("sendMessage")).toEqual([]);
	});

	it("offers no decline on an event's day", async () => {
		const { secret, user } = await linked();
		await checkIn(user, await interview(user));
		const [call] = sent("sendMessage");
		const deliveryId = dataOf(call)(REVEAL_BUTTON).slice(2);
		forgetCalls();

		await tap(user, secret, `d:${deliveryId}`);

		expect(await onlyCard(user)).toMatchObject({ status: "ready" });
		expect(sent("editMessageText")).toEqual([]);
	});

	it("takes no answers when the send settles after It got moved re-dated its card (#1279 review)", async () => {
		const { user } = await linked();
		await checkIn(user, await interview(user));
		const card = await onlyCard(user);
		const [delivery] = await user.root.run((ctx) =>
			ctx.db.query("outreach_deliveries").collect()
		);
		if (!delivery) {
			throw new Error("no delivery");
		}
		// A session's card is re-dated in place, left open: as if the move
		// landed between the claim and this send's settling.
		await user.root.run(async (ctx) => {
			await ctx.db.patch("follow_up_cards", card._id, {
				anchorDate: "2026-11-20",
			});
			await ctx.db.patch("outreach_deliveries", delivery._id, {
				checkInOpen: undefined,
			});
		});

		const { telegramAdapter } = await import("./adapter");
		await user.root.run(async (ctx) => {
			await telegramAdapter.afterSent?.(ctx, delivery._id);
		});

		const after = await user.root.run((ctx) =>
			ctx.db.get("outreach_deliveries", delivery._id)
		);
		expect(after?.checkInOpen).toBeUndefined();
	});

	it("redirects Open Xolace to the app's check-in on the card, and refuses anything else", async () => {
		const t = backend();
		const cardId = "k57abc123def456ghi789jkl0mn12pq3";
		const ok = await t.fetch(`/telegram/open/card/${cardId}`, {
			method: "GET",
		});
		expect(ok.status).toBe(302);
		expect(ok.headers.get("Location")).toBe(
			`xolace://check-in?cardId=${cardId}&from=telegram`
		);
		for (const bad of ["card/", "card/short", `card/${cardId}/more`]) {
			const res = await t.fetch(`/telegram/open/${bad}`, { method: "GET" });
			expect(res.status, bad).toBe(404);
		}
	});
});
