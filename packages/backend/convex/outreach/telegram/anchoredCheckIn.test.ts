// @vitest-environment edge-runtime
/**
 * #1112: a Telegram check-in offers its anchor's answers, end to end through
 * the inbound handler on the recorded Bot API calls. Before the reveal the
 * first line asks how they are, with the feeling answers; revealed, an
 * anchored check-in quotes its question with that anchor's answers, and a
 * tap resolves the card with that answer. After a not-good answer the reply
 * links to the next step in the app. What can go wrong: a tool or event
 * reaches a message outside the reveal; It got moved becomes a dead button;
 * a button from before an event's midnight stops answering after it; an
 * older message's buttons stop working; a forged, foreign or repeated tap
 * changes a card; a forgotten anchor's answer is still kept; a careful
 * check-in's buttons change; the link carries words.
 */
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { fallbackFollowUpCard } from "../../ai/prompts/followUpCardWriter";
import { EVENT_AFTER_CARD_TEXT } from "../../followUps/anchors";
import { seedSession } from "../../test/fixtures.helpers";
import type { SeededUser } from "../../test/harness.helpers";
import { asNewUser } from "../../test/harness.helpers";
import {
	aggregatesMock,
	ragMock,
	revenuecatMock,
} from "../../test/mocks.helpers";
import { appLink, nextStepLink } from "./appLinks";
import {
	ALREADY_ANSWERED_TOAST,
	ANSWER_BUTTONS,
	CHECKED_IN,
	CHECKED_IN_ANCHORED,
	NEXT_STEP_BUTTON,
	OPEN_XOLACE_BUTTON,
	REVEAL_BUTTON,
	SUPPORT_RESOURCES_BUTTON,
} from "./copy";
import {
	backend,
	configure,
	events,
	failNext,
	forgetCalls,
	linkChat,
	post,
	processFor,
	processSoon,
	SITE_URL,
	STRANGER_CHAT,
	sent,
	setTelegram,
	stubTelegramEachTest,
} from "./telegram.helpers";

const WALK_OR_BLOCK = /walk|block/i;
const ANCHORED_CALLBACK_DATA = /^a:[a-z_]+:[A-Za-z0-9_-]+$/;
const HELPED_CALLBACK_DATA = /^h:[A-Za-z0-9_-]+$/;
const WALK_ROUND_THE_BLOCK = /walk|round the block/i;
const SURGERY_DETAIL = /surgery|knee|Friday/i;
const JADE_DETAIL = /Jade|broke/i;
const WALK_OR_BREATHING = /walk|breathing/i;

vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../revenuecat", () => revenuecatMock(() => false));
vi.mock("../../rag", () => ragMock());
vi.mock("../../lib/pushNotifications", () => ({
	sendPushToProfile: () => Promise.resolve(),
}));
// Supersession starts a workflow; only start and cancel are faked.
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_started" as never;
		cancel = () => Promise.resolve();
	}
	return { ...real, WorkflowManager };
});
// A tap's AI reply (#770) is reply.test.ts's subject; here it's fixed.
const REPLY = "Thanks for checking in.\nHow's the rest of today?";
vi.mock("../../ai/telegram/reply", () => ({ writeReply: async () => REPLY }));

stubTelegramEachTest();
afterEach(() => {
	vi.unstubAllEnvs();
});

const DAY = 24 * 3_600_000;
const FIRST_MESSAGE_ID = 101;
const CARD_TEXT = "Work has been a lot since Tuesday's review.";
const TOOL_QUESTION = "Did your walk round the block help?";
const WALK = "your walk round the block";

/** A user with a linked chat, push on too. */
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

let nextWorkflow = 0;
async function seedCard(
	user: SeededUser,
	card: Partial<Doc<"follow_up_cards">> = {}
) {
	nextWorkflow += 1;
	const workflowId = `wf_anchored_${nextWorkflow}` as WorkflowId;
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	const cardId = await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: CARD_TEXT,
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "pending",
			tier: "standard",
			workflowId,
			...card,
		})
	);
	return { cardId, sessionId, workflowId };
}

/** A told item of theirs, kept from `sessionId`. */
const tellItem = (
	user: SeededUser,
	sessionId: Id<"sessions">,
	item: Partial<Doc<"memory_items">> &
		Pick<Doc<"memory_items">, "text" | "type">
) =>
	user.root.run((ctx) =>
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

const tellTool = (
	user: SeededUser,
	sessionId: Id<"sessions">,
	name: string,
	importance = 0.8
) =>
	tellItem(user, sessionId, {
		importance,
		quote: `${name} helped`,
		text: `${name} helps them.`,
		tool: { name, steps: ["Start"], whenToUse: "when it gets loud" },
		type: "tool",
	});

/** A check-in about whether the walk helped, and the walk. */
async function toolCard(
	user: SeededUser,
	card: Partial<Doc<"follow_up_cards">> = {}
) {
	const seeded = await seedCard(user, {
		anchorKind: "tool",
		anchorQuestion: TOOL_QUESTION,
		...card,
	});
	const walk = await tellTool(user, seeded.sessionId, WALK);
	await user.root.run((ctx) =>
		ctx.db.patch("follow_up_cards", seeded.cardId, { anchorItemId: walk })
	);
	return { ...seeded, walk };
}

/** "YYYY-MM-DD" in UTC, `days` from now: they have no time zone set. */
const dayFromNow = (days: number) =>
	new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

/** A check-in about their interview on `date`. */
async function eventCard(user: SeededUser, date: string) {
	const seeded = await seedCard(user, {
		anchorDate: date,
		anchorKind: "event",
		anchorQuestion: "The interview is close. How are you feeling?",
		anchorQuestionAfter: "How did the interview go?",
	});
	const item = await tellItem(user, seeded.sessionId, {
		event: { date, name: "your interview" },
		quote: "my interview is coming up",
		text: "They have a job interview.",
		type: "upcoming_event",
	});
	await user.root.run((ctx) =>
		ctx.db.patch("follow_up_cards", seeded.cardId, { anchorItemId: item })
	);
	return { ...seeded, item };
}

/** The card's workflow nudges, and the delivery runs. */
async function nudge(user: SeededUser, workflowId: WorkflowId) {
	await user.root.mutation(internal.followUps.sendFollowUpNudge, {
		workflowId,
	});
	await processSoon(user.root);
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

let nextUpdate = 70_000;
function tapUpdate(data: string, chat = STRANGER_CHAT) {
	nextUpdate += 1;
	return {
		callback_query: {
			chat_instance: "1",
			data,
			from: { first_name: "Sam", id: chat, is_bot: false },
			id: `cb_${nextUpdate}`,
			message: {
				chat: { id: chat, type: "private" },
				date: 0,
				message_id: FIRST_MESSAGE_ID,
			},
		},
		update_id: nextUpdate,
	};
}

async function tap(user: SeededUser, secret: string, data: string) {
	await post(user.root, tapUpdate(data), secret);
	await processSoon(user.root);
}

/** The sent check-in's button for `text`, as Telegram sends it back. */
function dataOf(call: { params: Record<string, unknown> } | undefined) {
	return (text: string) => {
		const data = buttonsOf(call).find((b) => b.text === text)?.callback_data;
		if (!data) {
			throw new Error(`no ${text} button`);
		}
		return data;
	};
}

/** Nudge, then reveal: the check-in as sent and as revealed. */
async function revealed(
	user: SeededUser,
	secret: string,
	workflowId: WorkflowId
) {
	await nudge(user, workflowId);
	const [sentCall] = sent("sendMessage");
	forgetCalls();
	await tap(user, secret, dataOf(sentCall)(REVEAL_BUTTON));
	const [edit] = sent("editMessageText");
	forgetCalls();
	return { edit, sentCall };
}

const cardOf = (user: SeededUser, cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

const toasts = () => sent("answerCallbackQuery").map((c) => c.params.text);
const replyCalls = () => sent("sendMessage");
const collapsedTo = () =>
	sent("editMessageText").map((c) => ({
		buttons: buttonsOf(c).length,
		text: c.params.text,
	}));

describe("an anchored check-in on Telegram", () => {
	it("asks how they are until it is revealed, with no word of the anchor", async () => {
		const { secret, user } = await linked();
		const { workflowId } = await toolCard(user);

		await nudge(user, workflowId);

		const [call] = sent("sendMessage");
		expect(call?.params.text).toBe(fallbackFollowUpCard("standard"));
		expect(labels(call)).toEqual([
			ANSWER_BUTTONS.lighter,
			ANSWER_BUTTONS.still_here,
			ANSWER_BUTTONS.heavier,
			REVEAL_BUTTON,
		]);
		expect(JSON.stringify(call?.params)).not.toMatch(WALK_OR_BLOCK);
		expect(secret).toBeTruthy();
	});

	it("revealed, quotes the anchor's question with its answers, and a tap resolves with that answer", async () => {
		const { secret, user } = await linked();
		const { cardId, workflowId } = await toolCard(user);

		const { edit, sentCall } = await revealed(user, secret, workflowId);

		const firstLine = fallbackFollowUpCard("standard");
		expect(edit?.params).toMatchObject({
			entities: [
				{
					length: TOOL_QUESTION.length,
					offset: firstLine.length + 2,
					type: "blockquote",
				},
			],
			message_id: FIRST_MESSAGE_ID,
			text: `${firstLine}\n\n${TOOL_QUESTION}`,
		});
		expect(labels(edit)).toEqual([
			"It helped",
			"A little",
			"Not this time",
			"Didn't get to it",
		]);
		// Small and validated: the answer's key and the delivery, within 64 bytes.
		for (const button of buttonsOf(edit)) {
			expect(button.callback_data).toMatch(ANCHORED_CALLBACK_DATA);
			expect(new TextEncoder().encode(button.callback_data).length).toBe(
				button.callback_data?.length
			);
			expect(button.callback_data?.length).toBeLessThanOrEqual(64);
		}
		const deliveryId = dataOf(sentCall)(REVEAL_BUTTON).slice(2);
		expect(dataOf(edit)("A little")).toBe(`a:a_little:${deliveryId}`);

		await tap(user, secret, dataOf(edit)("A little"));

		expect(await cardOf(user, cardId)).toMatchObject({
			anchorAnswer: "a_little",
			status: "resolved",
			userResponse: "lighter",
		});
		// The chat keeps the collapsed line: a plain tick, never the answer.
		expect(collapsedTo()).toEqual([{ buttons: 0, text: CHECKED_IN_ANCHORED }]);
		expect(toasts()).toEqual([undefined]);
		// A good answer's reply stays as it is: no buttons under it.
		expect(replyCalls().map((c) => c.params.text)).toEqual([REPLY]);
		expect(buttonsOf(replyCalls()[0])).toEqual([]);
	});

	it("drops It got moved from an event's buttons, before and after its day", async () => {
		const { secret, user } = await linked();
		const { cardId, workflowId } = await eventCard(user, dayFromNow(-1));

		const { edit } = await revealed(user, secret, workflowId);

		expect(edit?.params.text).toContain("How did the interview go?");
		expect(labels(edit)).toEqual(["It went well", "Mixed", "It was hard"]);
		await tap(user, secret, dataOf(edit)("It went well"));
		expect(await cardOf(user, cardId)).toMatchObject({
			anchorAnswer: "went_well",
			userResponse: "lighter",
		});
	});

	it("takes a before-version button tapped once the event's day is over", async () => {
		const { secret, user } = await linked();
		const { cardId, workflowId } = await eventCard(user, dayFromNow(0));

		const { edit } = await revealed(user, secret, workflowId);
		expect(labels(edit)).toEqual(["Steady enough", "Nervous", "Dreading it"]);

		// Past their midnight: the card now asks how it went.
		vi.advanceTimersByTime(DAY);
		await tap(user, secret, dataOf(edit)("Nervous"));

		expect(await cardOf(user, cardId)).toMatchObject({
			anchorAnswer: "nervous",
			status: "resolved",
			userResponse: "still_here",
		});
	});

	it("still takes an older message's feeling buttons, and the response alone counts", async () => {
		const { secret, user } = await linked();
		const { cardId, workflowId } = await toolCard(user);
		await nudge(user, workflowId);
		const [call] = sent("sendMessage");
		forgetCalls();

		// The format every check-in sent before #1112: a letter and the delivery.
		const old = dataOf(call)(ANSWER_BUTTONS.heavier);
		expect(old).toMatch(HELPED_CALLBACK_DATA);
		await tap(user, secret, old);

		const card = await cardOf(user, cardId);
		expect(card).toMatchObject({ status: "resolved", userResponse: "heavier" });
		expect(card?.anchorAnswer).toBeUndefined();
		expect(collapsedTo()).toEqual([{ buttons: 0, text: CHECKED_IN.heavier }]);
	});

	it("ignores forged, foreign and unoffered anchor answers", async () => {
		const { secret, user } = await linked();
		const { cardId, workflowId } = await eventCard(user, dayFromNow(-1));
		const { edit } = await revealed(user, secret, workflowId);
		const good = dataOf(edit)("It went well");
		const deliveryId = good.split(":")[2] ?? "";
		const other = await toolCard(await asNewUser());

		const forged = [
			// It got moved is no answer: never a button, never resolves.
			`a:moved:${deliveryId}`,
			`a:bogus:${deliveryId}`,
			`a:went_well:${deliveryId}:x`,
			`a:went_well:${other.cardId}`,
			`a:WENT_WELL:${deliveryId}`,
			`a::${deliveryId}`,
			`a:went_well:${"a".repeat(60)}`,
		];
		for (const data of forged) {
			await tap(user, secret, data);
		}
		// The right data, from another chat.
		await post(user.root, tapUpdate(good, STRANGER_CHAT + 7), secret);
		await processSoon(user.root);

		expect(await cardOf(user, cardId)).toMatchObject({ status: "pending" });
		expect(sent("editMessageText")).toHaveLength(0);
		expect(toasts()).toEqual(new Array(forged.length + 1).fill(undefined));
		// The reveal took the first tap update; the forged ones follow.
		const taps = (await events(user.root))
			.filter((e) => Number(e.providerEventId) > 70_000)
			.slice(1);
		expect(taps.map((e) => e.status)).toEqual(
			new Array(forged.length + 1).fill("ignored")
		);
	});

	it("a second tap on an answered card says so and changes nothing", async () => {
		const { secret, user } = await linked();
		const { cardId, workflowId } = await toolCard(user);
		const { edit } = await revealed(user, secret, workflowId);
		await tap(user, secret, dataOf(edit)("It helped"));
		const answered = await cardOf(user, cardId);
		forgetCalls();

		await tap(user, secret, dataOf(edit)("Not this time"));

		expect(await cardOf(user, cardId)).toEqual(answered);
		expect(toasts()).toEqual([ALREADY_ANSWERED_TOAST]);
		expect(collapsedTo()).toEqual([{ buttons: 0, text: CHECKED_IN_ANCHORED }]);
		expect(replyCalls()).toHaveLength(0);
	});

	it.each([
		[
			"the anchor is forgotten",
			async (user: SeededUser, walk: Id<"memory_items">) => {
				await user.t.mutation(api.memory.remember.forget, { itemId: walk });
			},
		],
		[
			"memory is turned off",
			async (user: SeededUser) => {
				await user.t.mutation(api.preferences.update, {
					personalMemoryEnabled: false,
				});
			},
		],
	])(
		"resolves a tap after %s, dropping the stale answer",
		async (_case, go) => {
			const { secret, user } = await linked();
			const { cardId, walk, workflowId } = await toolCard(user);
			const { edit } = await revealed(user, secret, workflowId);
			await go(user, walk);
			await processSoon(user.root);

			await tap(user, secret, dataOf(edit)("Not this time"));

			const card = await cardOf(user, cardId);
			expect(card).toMatchObject({
				status: "resolved",
				userResponse: "still_here",
			});
			expect(card?.anchorAnswer).toBeUndefined();
		}
	);

	it.each([
		[
			"the anchor is forgotten",
			async (user: SeededUser, walk: Id<"memory_items">) => {
				await user.t.mutation(api.memory.remember.forget, { itemId: walk });
			},
		],
		[
			"memory is turned off",
			async (user: SeededUser) => {
				await user.t.mutation(api.preferences.update, {
					personalMemoryEnabled: false,
				});
			},
		],
	])(
		"a reveal held back by a 429 never quotes the anchor once %s",
		async (_case, go) => {
			const { secret, user } = await linked();
			const { walk, workflowId } = await toolCard(user);
			await nudge(user, workflowId);
			const [sentCall] = sent("sendMessage");
			failNext("editMessageText", {
				description: "Too Many Requests: retry after 60",
				error_code: 429,
				parameters: { retry_after: 60 },
			});
			await tap(user, secret, dataOf(sentCall)(REVEAL_BUTTON));
			// The first try quoted the question, and Telegram refused it.
			expect(sent("editMessageText").map((c) => c.params.text)).toEqual([
				`${fallbackFollowUpCard("standard")}\n\n${TOOL_QUESTION}`,
			]);
			forgetCalls();

			await go(user, walk);
			await processFor(user.root, 60 * 1000);

			const [retried, ...rest] = sent("editMessageText");
			expect(rest).toEqual([]);
			expect(retried?.params.text).toBe(
				`${fallbackFollowUpCard("standard")}\n\n${CARD_TEXT}`
			);
			expect(labels(retried)).toEqual([
				ANSWER_BUTTONS.lighter,
				ANSWER_BUTTONS.still_here,
				ANSWER_BUTTONS.heavier,
			]);
			expect(JSON.stringify(retried?.params)).not.toMatch(WALK_ROUND_THE_BLOCK);
		}
	);
});

describe("an anchor about a loss, a breakup, their health or their care", () => {
	/** The reveal as today's: the card text quoted, the feeling answers. */
	function expectCardTextReveal(
		edit: { params: Record<string, unknown> } | undefined,
		cardText = CARD_TEXT
	) {
		expect(edit?.params.text).toBe(
			`${fallbackFollowUpCard("standard")}\n\n${cardText}`
		);
		expect(labels(edit)).toEqual([
			ANSWER_BUTTONS.lighter,
			ANSWER_BUTTONS.still_here,
			ANSWER_BUTTONS.heavier,
		]);
	}

	it("an event about a health procedure reveals its card text, never the event or its question", async () => {
		const { secret, user } = await linked();
		const date = dayFromNow(-1);
		const { cardId, sessionId, workflowId } = await seedCard(user, {
			anchorDate: date,
			anchorKind: "event",
			anchorQuestion: "Friday is close. How are you feeling about it?",
			anchorQuestionAfter: "How did Friday go?",
		});
		const item = await tellItem(user, sessionId, {
			event: { date, name: "your knee surgery" },
			quote: "my knee surgery is on Friday",
			text: "They have knee surgery on Friday.",
			type: "upcoming_event",
		});
		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", cardId, { anchorItemId: item })
		);

		const { edit, sentCall } = await revealed(user, secret, workflowId);

		// Its day is over: the feeling question that names no event (#1107).
		expectCardTextReveal(edit, EVENT_AFTER_CARD_TEXT);
		expect(JSON.stringify(edit?.params)).not.toMatch(SURGERY_DETAIL);
		// An anchor answer that arrives anyway still answers, as it always has.
		const deliveryId = dataOf(sentCall)(REVEAL_BUTTON).slice(2);
		await tap(user, secret, `a:went_well:${deliveryId}`);
		expect(await cardOf(user, cardId)).toMatchObject({
			anchorAnswer: "went_well",
			status: "resolved",
			userResponse: "lighter",
		});
	});

	it("a told item about a breakup reveals its card text, never the item or its question", async () => {
		const { secret, user } = await linked();
		const { cardId, sessionId, workflowId } = await seedCard(user, {
			anchorKind: "told_item",
			anchorQuestion: "How has it been with Jade lately?",
		});
		const item = await tellItem(user, sessionId, {
			quote: "Jade and I broke up last month",
			text: "Jade broke up with them last month.",
			type: "person",
		});
		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", cardId, { anchorItemId: item })
		);

		const { edit } = await revealed(user, secret, workflowId);

		expectCardTextReveal(edit);
		expect(JSON.stringify(edit?.params)).not.toMatch(JADE_DETAIL);
	});

	it("an event about nothing sensitive still reveals its question and its answers", async () => {
		const { secret, user } = await linked();
		const { workflowId } = await eventCard(user, dayFromNow(-1));

		const { edit } = await revealed(user, secret, workflowId);

		expect(edit?.params.text).toBe(
			`${fallbackFollowUpCard("standard")}\n\nHow did the interview go?`
		);
		expect(labels(edit)).toEqual(["It went well", "Mixed", "It was hard"]);
	});
});

describe("careful check-ins keep their buttons", () => {
	it("an acute check-in reveals its card text with today's two answers, anchor or not", async () => {
		const { secret, user } = await linked();
		const { workflowId } = await toolCard(user, { tier: "acute" });

		const { edit, sentCall } = await revealed(user, secret, workflowId);

		const expected = [ANSWER_BUTTONS.lighter, ANSWER_BUTTONS.still_here];
		expect(labels(sentCall)).toEqual([...expected, REVEAL_BUTTON]);
		expect(labels(edit)).toEqual(expected);
		expect(edit?.params.text).toContain(CARD_TEXT);
		expect(edit?.params.text).not.toContain(TOOL_QUESTION);
	});

	it("an escalation-derived check-in reveals its card text with today's answers and support", async () => {
		const { secret, user } = await linked();
		const { cardId, workflowId } = await toolCard(user, {
			escalationDerived: true,
		});

		const { edit } = await revealed(user, secret, workflowId);

		expect(labels(edit)).toEqual([
			ANSWER_BUTTONS.lighter,
			ANSWER_BUTTONS.still_here,
			ANSWER_BUTTONS.heavier,
			SUPPORT_RESOURCES_BUTTON,
		]);
		expect(edit?.params.text).not.toContain(TOOL_QUESTION);
		// An anchor answer is never one it offered.
		const deliveryId = dataOf(edit)(ANSWER_BUTTONS.lighter).slice(2);
		await tap(user, secret, `a:helped:${deliveryId}`);
		expect(await cardOf(user, cardId)).toMatchObject({ status: "pending" });

		// Heavier keeps today's reply buttons: support and Open Xolace.
		await tap(user, secret, dataOf(edit)(ANSWER_BUTTONS.heavier));
		expect(labels(replyCalls().at(-1))).toEqual([
			SUPPORT_RESOURCES_BUTTON,
			OPEN_XOLACE_BUTTON,
		]);
	});
});

describe("the next step after a not-good answer", () => {
	it("links into the app with the card's id and nothing else", async () => {
		const { secret, user } = await linked();
		const { cardId, sessionId, workflowId } = await toolCard(user);
		await tellTool(user, sessionId, "the box breathing", 0.6);
		const { edit } = await revealed(user, secret, workflowId);

		await tap(user, secret, dataOf(edit)("Not this time"));

		const [reply] = replyCalls();
		expect(reply?.params.text).toBe(REPLY);
		const buttons = buttonsOf(reply);
		expect(buttons).toEqual([
			{ text: NEXT_STEP_BUTTON, url: nextStepLink(cardId) },
		]);
		expect(nextStepLink(cardId)).toBe(
			`${SITE_URL}/telegram/open/check-in/${cardId}`
		);
		expect(JSON.stringify(buttons)).not.toMatch(WALK_OR_BREATHING);

		// The app opens it on that step, never the question again.
		const answered = await user.t.query(api.followUps.waiting.getAnswered, {
			cardId,
		});
		expect(answered).toMatchObject({
			answer: {
				answer: "not_this_time",
				label: "Not this time",
				response: "still_here",
			},
			card: { _id: cardId, anchor: { kind: "tool", question: TOOL_QUESTION } },
		});
		expect(
			await user.t.query(api.followUps.nextStep.get, {
				answer: "not_this_time",
				cardId,
			})
		).toMatchObject({ tool: { name: "the box breathing" } });
	});

	it("on a mirror check-in, puts the link in place of Open Xolace after Heavier, under support", async () => {
		const { secret, user } = await linked();
		const { cardId, sessionId, workflowId } = await seedCard(user);
		await tellTool(user, sessionId, WALK);
		await nudge(user, workflowId);
		const [call] = sent("sendMessage");
		forgetCalls();

		await tap(user, secret, dataOf(call)(ANSWER_BUTTONS.heavier));

		expect(buttonsOf(replyCalls()[0])).toEqual([
			{ text: SUPPORT_RESOURCES_BUTTON, url: appLink("support") },
			{ text: NEXT_STEP_BUTTON, url: nextStepLink(cardId) },
		]);
		expect(
			await user.t.query(api.followUps.waiting.getAnswered, { cardId })
		).toMatchObject({
			answer: { answer: "heavier", response: "heavier" },
			card: { anchor: { kind: "mirror", question: CARD_TEXT } },
		});
	});

	it("offers no link when memory has no step: no told tool", async () => {
		const { secret, user } = await linked();
		const { workflowId } = await seedCard(user);
		await nudge(user, workflowId);
		const [call] = sent("sendMessage");
		forgetCalls();

		await tap(user, secret, dataOf(call)(ANSWER_BUTTONS.still_here));

		expect(buttonsOf(replyCalls()[0])).toEqual([]);
	});

	it("serves the answered card to its owner only, and never one still open", async () => {
		const { user } = await linked();
		const { cardId } = await toolCard(user);
		expect(
			await user.t.query(api.followUps.waiting.getAnswered, { cardId })
		).toBeNull();
		await user.t.mutation(api.followUps.resolveCard, {
			anchorAnswer: "didnt_get_to_it",
			cardId,
			response: "still_here",
		});
		const stranger = await asNewUser();
		expect(
			await stranger.t.query(api.followUps.waiting.getAnswered, { cardId })
		).toBeNull();
		expect(
			await user.t.query(api.followUps.waiting.getAnswered, { cardId })
		).toMatchObject({ answer: { answer: "didnt_get_to_it" } });
		// The id comes from a link: a malformed one is no card, not an error.
		expect(
			await user.t.query(api.followUps.waiting.getAnswered, {
				cardId: "not-a-card",
			})
		).toBeNull();
	});

	it("redirects the link to the app's answered check-in, and refuses anything else", async () => {
		const t = backend();
		const cardId = "k57abc123def456ghi789jkl0mn12pq3";
		const ok = await t.fetch(`/telegram/open/check-in/${cardId}`, {
			method: "GET",
		});
		expect(ok.status).toBe(302);
		expect(ok.headers.get("Location")).toBe(
			`xolace://check-in?cardId=${cardId}&answered=1&from=telegram`
		);
		for (const bad of [
			"check-in/",
			"check-in/short",
			"check-in/abc?x=1",
			`check-in/${cardId}/more`,
		]) {
			const res = await t.fetch(`/telegram/open/${bad}`, { method: "GET" });
			expect(res.status, bad).toBe(404);
		}
	});
});
