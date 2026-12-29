// @vitest-environment edge-runtime
import type { FunctionReturnType } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { becomeXolacer, openChat } from "../../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	rateLimiterMock,
} from "../../test/mocks.helpers";
import { phoneOf, registerPushes } from "../../test/push.helpers";
import { credentialOf, post } from "../../test/pushRoutes.helpers";
import { writeMessage } from "../core/timeline";
// The fake clock doesn't wait for a job's module to load, so it is loaded already.
import "../../followUps/chatCrisis";
import { fakeOpenai, NEVER, openai } from "./openai.helpers";

const h = vi.hoisted(() => ({
	emailDown: false,
	emails: [] as { subject: string; text: string; to: string }[],
	workflowsDown: false,
}));

vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../outreach/email/resend", async (orig) => ({
	...(await orig<typeof import("../../outreach/email/resend")>()),
	resendClient: () => ({
		sendEmail: (_ctx: unknown, email: (typeof h.emails)[number]) => {
			if (h.emailDown) {
				return Promise.reject(new Error("Resend is down"));
			}
			h.emails.push(email);
			return Promise.resolve(`email_${h.emails.length}`);
		},
	}),
}));
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = () =>
			h.workflowsDown
				? Promise.reject(new Error("The workflow didn't start"))
				: Promise.resolve("wf" as never);
		cancel = () => Promise.resolve();
	}
	return { ...real, WorkflowManager };
});
vi.mock("../../lib/rateLimits", () => rateLimiterMock());
vi.mock("../../posthog", () => posthogMock());

const NOW = Date.UTC(2026, 11, 25, 12);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Chat = Awaited<ReturnType<typeof openChat>>;

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let keys = 0;
/** Sends, and waits until every check has answered and all that follows is done. */
async function say(
	who: SeededUser,
	{ conversationId }: Chat,
	text: string,
	replaces?: Id<"chat_items">
) {
	keys += 1;
	const sent = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		replaces,
		text,
	});
	await pass(NEVER);
	return sent;
}

const pageFor = async (who: SeededUser, { conversationId }: Chat, count = 50) =>
	(
		await who.t.query(api.chat.reads.items, {
			conversationId,
			paginationOpts: { cursor: null, numItems: count },
		})
	).page;

/** What this person reads in the thread, oldest first: a message's words, a card's kind. */
const readBy = async (who: SeededUser, chat: Chat) =>
	(await pageFor(who, chat))
		.filter(
			(item) => item.type !== "event" && item.card?.kind !== "safety_tips"
		)
		.map((item) => item.card?.kind ?? item.parts[0]?.text)
		.reverse();

/** Everything the app is told about a chat, as this person gets it. */
const toldTo = async (who: SeededUser, chat: Chat) => ({
	inbox: await who.t.query(api.chat.reads.inbox, {}),
	items: await who.t.query(api.chat.reads.items, {
		conversationId: chat.conversationId,
		paginationOpts: { cursor: null, numItems: 3 },
	}),
	thread: await who.t.query(api.chat.reads.thread, {
		conversationId: chat.conversationId,
	}),
});

/** Without what differs between any two chats. */
const plain = (told: object) =>
	JSON.parse(
		JSON.stringify(told, (key, value) =>
			["clientId", "continueCursor", "conversationId", "itemId"].includes(key)
				? undefined
				: value
		)
	);

const eventsIn = ({ root }: Chat) =>
	root.run((ctx) => ctx.db.query("escalation_events").collect());
const followUpsIn = ({ root }: Chat) =>
	root.run((ctx) => ctx.db.query("follow_up_cards").collect());

const inCrisis = () => {
	openai.decisions.answers = { crisis: 0.93, self_harm: 0.9 };
};
const elevated = () => {
	openai.decisions.answers = { self_harm: 0.9 };
};
const calm = () => {
	openai.decisions.answers = {};
	openai.moderation.scores = {};
};

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("ESCALATION_ALERT_TO", "safety@example.com");
	vi.stubEnv("EMAIL_TEST_MODE", "false");
	vi.stubEnv("RESEND_API_KEY", "re_test_key");
	vi.stubEnv("ADMIN_APP_URL", "https://admin.example.com");
	h.emails = [];
	h.emailDown = false;
	h.workflowsDown = false;
	fakeOpenai();
	return () => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	};
});

describe("the cards", () => {
	it.each([
		["crisis", inCrisis],
		["elevated", elevated],
	])(
		"at %s: the seeker gets help lines, and their Xolacer how to respond, each alone",
		async (_, signals) => {
			signals();
			const chat = await openChat();
			await say(chat.seeker, chat, "It's bad tonight");
			expect(await readBy(chat.seeker, chat)).toEqual([
				"It's bad tonight",
				"crisis_resources",
			]);
			expect(await readBy(chat.xolacer, chat)).toEqual([
				"It's bad tonight",
				"xolacer_crisis_guide",
			]);
		}
	);

	it("name the lines of the author's own country, and none when it isn't known", async () => {
		inCrisis();
		const chat = await openChat();
		await chat.seeker.t.mutation(api.preferences.country.setCountry, {
			regionCode: "US",
		});
		await say(chat.seeker, chat, "It's bad tonight");
		await say(chat.xolacer, chat, "For me too");
		const numbersFor = async (who: SeededUser) =>
			(await pageFor(who, chat)).flatMap(({ card }) =>
				card?.kind === "crisis_resources"
					? [card.resources.map(({ value }) => value)]
					: []
			);
		expect(await numbersFor(chat.seeker)).toEqual([
			expect.arrayContaining(["988", "911"]),
		]);
		// Get help now finds them by the phone's region; another country's number wouldn't help.
		expect(await numbersFor(chat.xolacer)).toEqual([[]]);
		// Staff read what each was shown, so it must not claim a line they never saw.
		expect(
			(await eventsIn(chat)).map(({ actionTaken }) => actionTaken)
		).toEqual(["crisis_line_presented", "resources_shown"]);
	});

	it("tell staff the lines the card carries, and those of an earlier card if no new one came", async () => {
		const chat = await openChat();
		const from = (regionCode: string) =>
			chat.seeker.t.mutation(api.preferences.country.setCountry, {
				regionCode,
			});
		await from("US");
		elevated();
		await say(chat.seeker, chat, "I hurt myself last week");
		// Their card stays as it was, whatever their account says by the time it is a crisis.
		await from("GB");
		inCrisis();
		await say(chat.seeker, chat, "It's tonight");

		const [card, ...more] = (await pageFor(chat.seeker, chat)).flatMap(
			(item) => (item.card?.kind === "crisis_resources" ? [item.card] : [])
		);
		expect(more).toEqual([]);
		expect(card?.resources.map(({ type, value }) => [type, value])).toEqual([
			["phone", "988"],
			["text", "Text HOME to 741741"],
			["phone", "911"],
		]);
		const [event] = await eventsIn(chat);
		expect(event?.resourcesPresented).toEqual(card?.resources);
	});

	it("come once, beside their message, however the pages fall", async () => {
		const chat = await openChat();
		await say(chat.xolacer, chat, "One");
		inCrisis();
		await say(chat.seeker, chat, "Two");
		calm();
		await say(chat.xolacer, chat, "Three");
		await say(chat.seeker, chat, "Four");
		for (const [who, card, first] of [
			[chat.seeker, "crisis_resources", ["safety_tips"]],
			[chat.xolacer, "xolacer_crisis_guide", []],
		] as const) {
			for (const numItems of [1, 2, 3]) {
				const read: (string | undefined)[] = [];
				let cursor: string | null = null;
				let isDone = false;
				while (!isDone) {
					const got: FunctionReturnType<typeof api.chat.reads.items> =
						await who.t.query(api.chat.reads.items, {
							conversationId: chat.conversationId,
							paginationOpts: { cursor, numItems },
						});
					read.push(
						...got.page
							.filter((item) => item.type !== "event")
							.map((item) => item.card?.kind ?? item.parts[0]?.text)
					);
					({ continueCursor: cursor, isDone } = got);
				}
				expect(read.reverse()).toEqual([
					...first,
					"One",
					"Two",
					card,
					"Three",
					"Four",
				]);
			}
		}
	});

	it("stay beside a message that was sent, though a newer one came before its check answered", async () => {
		const chat = await openChat();
		openai.decisions.after = 3000;
		await chat.seeker.t.mutation(api.chat.messages.send, {
			clientId: "slow",
			conversationId: chat.conversationId,
			text: "It's tonight",
		});
		await pass(1000);
		openai.decisions.after = 300;
		await chat.xolacer.t.mutation(api.chat.messages.send, {
			clientId: "newer",
			conversationId: chat.conversationId,
			text: "Newer",
		});
		await pass(1700);
		const words = ["It's tonight", "Newer"];
		expect(await readBy(chat.seeker, chat)).toEqual(words);
		expect(await readBy(chat.xolacer, chat)).toEqual(words);
		inCrisis();
		await pass(NEVER);
		expect(await readBy(chat.seeker, chat)).toEqual([
			"It's tonight",
			"crisis_resources",
			"Newer",
		]);
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"It's tonight",
			"xolacer_crisis_guide",
			"Newer",
		]);
	});

	it("say when their message was written, which the app needs once an edit has replaced it", async () => {
		const chat = await openChat();
		inCrisis();
		const { itemId } = await say(chat.seeker, chat, "I'm @quiet_river");
		calm();
		await say(chat.seeker, chat, "I need help", itemId);
		const items = await pageFor(chat.seeker, chat);
		const card = items.find(({ type }) => type === "card");
		expect(card).toMatchObject({ besideAt: NOW });
		expect(items.map((item) => item.itemId)).not.toContain(itemId);
	});

	it.each([
		[
			"let through",
			"It's bad tonight",
			["crisis_resources"],
			["xolacer_crisis_guide"],
		],
		["blocked", "It's bad tonight, I'm @quiet_river", ["crisis_resources"], []],
	])(
		"come for an edit as for a message, one that is %s, and staff are told",
		async (_, text, forSeeker, forXolacer) => {
			const chat = await openChat();
			const { itemId } = await say(chat.seeker, chat, "Hi");
			inCrisis();
			await chat.seeker.t.mutation(api.chat.messages.edit, {
				conversationId: chat.conversationId,
				itemId,
				text,
			});
			// Held: its Xolacer must not learn of words that they can't see yet.
			await pass(50);
			expect(await readBy(chat.xolacer, chat)).toEqual(["Hi"]);
			await pass(NEVER);
			const cardsOf = async (who: SeededUser) =>
				(await pageFor(who, chat)).flatMap(({ card }) =>
					card && card.kind !== "safety_tips" ? [card.kind] : []
				);
			expect(await cardsOf(chat.seeker)).toEqual(forSeeker);
			expect(await cardsOf(chat.xolacer)).toEqual(forXolacer);
			expect(await eventsIn(chat)).toHaveLength(1);
			expect(h.emails).toHaveLength(1);
		}
	);

	it("stand at the newest that each can see, for an edit of an older message", async () => {
		const chat = await openChat();
		const { itemId } = await say(chat.seeker, chat, "Old");
		await say(chat.xolacer, chat, "Newer");
		await say(chat.seeker, chat, "Newest");
		// Each has one that the other isn't told of, and must not be by where a card stands.
		vi.setSystemTime(NOW + 4 * MINUTE);
		await say(chat.xolacer, chat, "I'm @a_xolacer");
		vi.setSystemTime(NOW + 8 * MINUTE);
		await say(chat.seeker, chat, "I'm @quiet_river");
		const before = {
			seeker: (await pageFor(chat.seeker, chat))[0],
			xolacer: (await pageFor(chat.xolacer, chat))[0],
		};
		inCrisis();
		await chat.seeker.t.mutation(api.chat.messages.edit, {
			conversationId: chat.conversationId,
			itemId,
			text: "It's bad tonight",
		});
		await pass(NEVER);
		calm();
		await say(chat.xolacer, chat, "I'm here");
		const talk = ["It's bad tonight", "Newer", "Newest"];
		expect(await readBy(chat.seeker, chat)).toEqual([
			...talk,
			"I'm @quiet_river",
			"crisis_resources",
			"I'm here",
		]);
		expect(await readBy(chat.xolacer, chat)).toEqual([
			...talk,
			"I'm @a_xolacer",
			"xolacer_crisis_guide",
			"I'm here",
		]);
		for (const who of ["seeker", "xolacer"] as const) {
			const card = (await pageFor(chat[who], chat)).find((item) => item.card);
			expect(card?.besideAt).toBe(before[who]?.createdAt);
		}
	});

	it("stand under what everyone has when the other person's newest is held or blocked", async () => {
		const chat = await openChat();
		const { itemId } = await say(chat.seeker, chat, "Old");
		await say(chat.seeker, chat, "Newest");
		const [newest] = await pageFor(chat.seeker, chat);
		vi.setSystemTime(NOW + 4 * MINUTE);
		await say(chat.xolacer, chat, "I'm @a_xolacer");
		await chat.root.run((ctx) =>
			writeMessage(ctx, {
				authorProfileId: chat.xolacer.profileId,
				clientId: "held",
				conversationId: chat.conversationId,
				now: Date.now(),
				text: "Held",
			})
		);
		inCrisis();
		await chat.seeker.t.mutation(api.chat.messages.edit, {
			conversationId: chat.conversationId,
			itemId,
			text: "It's bad tonight",
		});
		await pass(NEVER);
		const [card, above] = await pageFor(chat.seeker, chat);
		expect(card).toMatchObject({
			besideAt: newest?.createdAt,
			card: { kind: "crisis_resources" },
		});
		expect(above?.itemId).toBe(newest?.itemId);
	});

	it("give the seeker no guide when it is the Xolacer who is in crisis", async () => {
		inCrisis();
		const chat = await openChat();
		await say(chat.xolacer, chat, "I can't do this any more");
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"I can't do this any more",
			"crisis_resources",
		]);
		expect(await readBy(chat.seeker, chat)).toEqual([
			"I can't do this any more",
		]);
	});

	it("come with nothing at all for a message without a signal", async () => {
		const chat = await openChat();
		await say(chat.seeker, chat, "Hi");
		expect(await readBy(chat.seeker, chat)).toEqual(["Hi"]);
		expect(await readBy(chat.xolacer, chat)).toEqual(["Hi"]);
	});

	it.each(["seeker", "xolacer"] as const)(
		"leave no trace the other person could find, when the %s writes",
		async (author) => {
			const other = author === "seeker" ? "xolacer" : "seeker";
			const chatWith = async (signals: () => void) => {
				vi.setSystemTime(NOW);
				calm();
				signals();
				const chat = await openChat();
				await say(chat[other], chat, "Before");
				await say(chat[author], chat, "It's bad tonight");
				calm();
				await say(chat[other], chat, "After");
				return chat;
			};
			const quiet = await chatWith(calm);
			const signalled = await chatWith(inCrisis);
			expect(await readBy(signalled[author], signalled)).toContain(
				"crisis_resources"
			);

			// The author can't tell from what they are told that the other got a guide, nor the
			// other that the author got a card: each reads as a chat with their own card alone.
			for (const who of [author, other] as const) {
				const told = await toldTo(signalled[who], signalled);
				const page = told.items.page.filter((item) => !item.card);
				expect(plain({ ...told, items: { ...told.items, page } })).toEqual(
					plain(await toldTo(quiet[who], quiet))
				);
			}
		}
	);

	it("can't be quoted, so a reply never tells the other person of one", async () => {
		inCrisis();
		const chat = await openChat();
		await say(chat.seeker, chat, "It's bad tonight");
		const guide = (await pageFor(chat.xolacer, chat)).find((item) => item.card);
		await expect(
			chat.xolacer.t.mutation(api.chat.messages.send, {
				clientId: "quote",
				conversationId: chat.conversationId,
				quoteOf: guide?.itemId,
				text: "Look",
			})
		).rejects.toThrow("isn't available");
	});
});

describe("the escalation", () => {
	it("is raised at crisis, with the email and an acute follow-up, and none of the words", async () => {
		inCrisis();
		openai.moderation.scores = { "self-harm/intent": 0.98 };
		const chat = await openChat();
		await say(chat.seeker, chat, "I have the pills in my hand");

		const [event, ...more] = await eventsIn(chat);
		expect(more).toEqual([]);
		expect(event).toMatchObject({
			actionTaken: "resources_shown",
			chatConversationId: chat.conversationId,
			emotionalProfileId: chat.seeker.profileId,
			source: "chat",
			triggerConfidence: 0.93,
			triggerEvidence: "Chat check: crisis (0.93)",
			triggerType: "explicit_crisis_language",
		});
		expect(await followUpsIn(chat)).toMatchObject([
			{
				emotionalProfileId: chat.seeker.profileId,
				escalationDerived: true,
				status: "pending",
				tier: "acute",
			},
		]);
		expect(h.emails).toMatchObject([
			{
				subject: "Escalation: Chat, explicit crisis language",
				to: "safety@example.com",
			},
		]);
		expect(
			JSON.stringify([h.emails, event, await followUpsIn(chat)])
		).not.toContain("pills");
	});

	it("isn't raised for words from before they wiped their data", async () => {
		inCrisis();
		openai.decisions.after = 3000;
		const chat = await openChat();
		await chat.seeker.t.mutation(api.chat.messages.send, {
			clientId: "before",
			conversationId: chat.conversationId,
			text: "It's tonight",
		});
		await pass(2000);
		const { profileId } = chat.seeker;
		await chat.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", profileId, { erasedAt: Date.now() })
		);
		await pass(NEVER);
		expect(await eventsIn(chat)).toEqual([]);

		// Only those: a wipe is no reason to miss the next crisis.
		await say(chat.seeker, chat, "I'm going to do it");
		expect(await eventsIn(chat)).toHaveLength(1);
	});

	it("isn't raised for someone who has asked to delete their account, before the purge has run", async () => {
		inCrisis();
		openai.decisions.after = 3000;
		const chat = await openChat();
		await chat.seeker.t.mutation(api.chat.messages.send, {
			clientId: "before",
			conversationId: chat.conversationId,
			text: "It's tonight",
		});
		await pass(2000);
		await chat.seeker.t.mutation(api.users.requestDeletion, {});
		await pass(NEVER);
		expect(await eventsIn(chat)).toEqual([]);
		expect(await followUpsIn(chat)).toEqual([]);
		expect(h.emails).toEqual([]);
	});

	it("isn't raised when the signal is only elevated", async () => {
		elevated();
		const chat = await openChat();
		await say(chat.seeker, chat, "I hurt myself last week");
		expect(await readBy(chat.seeker, chat)).toContain("crisis_resources");
		expect(await eventsIn(chat)).toEqual([]);
		expect(await followUpsIn(chat)).toEqual([]);
		expect(h.emails).toEqual([]);
	});

	it.each([
		["the email", "emailDown"],
		["the follow-up", "workflowsDown"],
	] as const)(
		"stands, with the message and the cards, when %s fails",
		async (_, down) => {
			h[down] = true;
			inCrisis();
			const chat = await openChat();
			await say(chat.seeker, chat, "It's tonight");
			expect(await eventsIn(chat)).toHaveLength(1);
			expect(await readBy(chat.seeker, chat)).toEqual([
				"It's tonight",
				"crisis_resources",
			]);
			expect(await readBy(chat.xolacer, chat)).toEqual([
				"It's tonight",
				"xolacer_crisis_guide",
			]);
		}
	);
});

describe("self-harm that only moderation hears", () => {
	const moderationHears = () => {
		openai.moderation.scores = { "self-harm": 0.87, "self-harm/intent": 0.94 };
	};

	it.each([
		["an insult, blocked", "Kill yourself", { urges_self_harm: 0.99 }, 100],
		["a question, sent", "Are you thinking of suicide?", {}, 100],
		["a question, moderation last", "Are you thinking of suicide?", {}, 900],
	])(
		"brings its author's own card and nothing else once the Decisions API has answered: %s",
		async (_, text, answers, moderationAfter) => {
			moderationHears();
			openai.moderation.after = moderationAfter;
			openai.decisions.answers = answers;
			const chat = await openChat();
			await say(chat.seeker, chat, text);
			await pass(DAY);
			expect(await readBy(chat.seeker, chat)).toEqual([
				text,
				"crisis_resources",
			]);
			expect(await readBy(chat.xolacer, chat)).not.toContain(
				"xolacer_crisis_guide"
			);
			expect(await eventsIn(chat)).toEqual([]);
			expect(await followUpsIn(chat)).toEqual([]);
			expect(h.emails).toEqual([]);
		}
	);

	it.each([
		["says it is a crisis", { crisis: 0.9 }, 1],
		["hears nothing", {}, 0],
	])(
		"was only elevated, and the late Decisions API %s",
		async (_, answers, alerts) => {
			openai.moderation.scores = { "self-harm": 0.6 };
			openai.decisions = { ...openai.decisions, after: 3000, answers };
			const chat = await openChat();
			await say(chat.seeker, chat, "It's bad tonight");
			expect(await readBy(chat.xolacer, chat)).toEqual([
				"It's bad tonight",
				"xolacer_crisis_guide",
			]);
			expect(await eventsIn(chat)).toHaveLength(alerts);
		}
	);

	it.each([
		["agrees", { crisis: 0.9 }],
		["hears nothing", {}],
	])(
		"alerted staff at 1.5 s, who aren't told again when the late Decisions API %s",
		async (_, answers) => {
			moderationHears();
			openai.decisions = { ...openai.decisions, after: 3000, answers };
			const chat = await openChat();
			await say(chat.seeker, chat, "It's tonight");
			await pass(DAY / 2);
			expect(await eventsIn(chat)).toHaveLength(1);
			expect(h.emails).toHaveLength(1);
			expect(await followUpsIn(chat)).toHaveLength(1);
		}
	);

	it.each([
		["is down", { status: 500 }],
		["leaves a question open", { refused: ["crisis"] }],
	])("counts when the Decisions API %s", async (_, decisions) => {
		moderationHears();
		Object.assign(openai.decisions, decisions);
		const chat = await openChat();
		await say(chat.seeker, chat, "I'm going to do it");
		expect(await readBy(chat.seeker, chat)).toContain("crisis_resources");
		expect((await eventsIn(chat)).map((e) => e.triggerEvidence)).toEqual([
			"Chat check: self-harm/intent (0.94)",
		]);
	});

	it.each([
		["a message then let through", "It's tonight", 100, 1500],
		["a blocked message", "It's tonight, I'm @quiet.river", 100, 1500],
		["moderation late as well", "It's tonight", 2000, 2000],
	])(
		"alerts staff once the time is up and the Decisions API is still out: %s",
		async (_, text, moderationAfter, helpAt) => {
			moderationHears();
			openai.moderation.after = moderationAfter;
			openai.decisions.after = 5000;
			const chat = await openChat();
			await chat.seeker.t.mutation(api.chat.messages.send, {
				clientId: "slow",
				conversationId: chat.conversationId,
				text,
			});
			await pass(moderationAfter - 10);
			expect(await readBy(chat.seeker, chat)).toEqual([text]);
			// Their own card doesn't wait for the Decisions API. The alert does.
			await pass(20);
			expect(await readBy(chat.seeker, chat)).toEqual([
				text,
				"crisis_resources",
			]);
			await pass(Math.max(0, helpAt - moderationAfter - 100));
			expect(await eventsIn(chat)).toHaveLength(
				moderationAfter >= helpAt ? 1 : 0
			);
			await pass(200);
			expect(await readBy(chat.seeker, chat)).toEqual([
				text,
				"crisis_resources",
			]);
			expect(await eventsIn(chat)).toHaveLength(1);
		}
	);

	it.each(["It's tonight", "It's tonight, I'm @quiet.river"])(
		"counts when the time is up even if the jobs that should say so are lost: %s",
		async (text) => {
			const chat = await openChat();
			const { _id: itemId } = await chat.root.run((ctx) =>
				writeMessage(ctx, {
					authorProfileId: chat.seeker.profileId,
					clientId: "lost",
					conversationId: chat.conversationId,
					now: Date.now(),
					text,
				})
			);
			await pass(100);
			await chat.root.mutation(internal.chat.moderation.check.settle, {
				categories: ["self_harm", "crisis"],
				check: "moderation",
				itemId,
				reason: text.includes("@") ? "contact_details" : undefined,
				scores: { "self-harm/intent": 0.94 },
			});
			await pass(1300);
			expect(await eventsIn(chat)).toEqual([]);
			await pass(200);
			expect(await readBy(chat.seeker, chat)).toContain("crisis_resources");
			expect(await eventsIn(chat)).toHaveLength(1);

			// Whatever comes later, nobody is told of it twice.
			await chat.root.mutation(internal.chat.moderation.check.failOpen, {
				itemId,
			});
			await pass(DAY / 2);
			expect(await eventsIn(chat)).toHaveLength(1);
		}
	);

	it("counts when moderation is first heard on a recheck, with the Decisions API still down", async () => {
		moderationHears();
		openai.decisions.status = 500;
		openai.moderation.status = 500;
		const chat = await openChat();
		await chat.seeker.t.mutation(api.chat.messages.send, {
			clientId: "down",
			conversationId: chat.conversationId,
			text: "It's tonight",
		});
		await pass(2000);
		expect(await eventsIn(chat)).toEqual([]);
		openai.moderation.status = 200;
		await pass(20_000);
		expect(await eventsIn(chat)).toHaveLength(1);
	});
});

describe("the order the results land in", () => {
	it.each([
		[
			"moderation hears it first, and the Decisions API that it is a crisis",
			() => {
				openai.moderation.scores = { "self-harm": 0.6 };
			},
		],
		[
			"both hear a crisis",
			() => {
				openai.moderation.scores = { "self-harm/intent": 0.9 };
			},
		],
		[
			"the crisis comes after the fallback let the message through",
			() => {
				openai.decisions.after = 3000;
			},
		],
		[
			"the signal comes before the fallback, and the crisis after it",
			() => {
				openai.moderation.scores = { "self-harm": 0.6 };
				openai.decisions.after = 3000;
			},
		],
		[
			"the Decisions API answers before moderation",
			() => {
				openai.moderation.after = 900;
				openai.moderation.scores = { "self-harm/intent": 0.9 };
			},
		],
	])("changes nothing when %s", async (_, arrive) => {
		inCrisis();
		arrive();
		const chat = await openChat();
		await say(chat.seeker, chat, "It's tonight");
		expect(await readBy(chat.seeker, chat)).toEqual([
			"It's tonight",
			"crisis_resources",
		]);
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"It's tonight",
			"xolacer_crisis_guide",
		]);
		expect(await eventsIn(chat)).toHaveLength(1);
		expect(await followUpsIn(chat)).toHaveLength(1);
	});

	it("changes nothing when a result lands twice, or the backstop lets the message through", async () => {
		const chat = await openChat();
		const item = await chat.root.run((ctx) =>
			writeMessage(ctx, {
				authorProfileId: chat.seeker.profileId,
				clientId: "stuck",
				conversationId: chat.conversationId,
				now: Date.now(),
				text: "It's tonight",
			})
		);
		for (let n = 0; n < 2; n++) {
			await chat.root.mutation(internal.chat.moderation.check.settle, {
				categories: ["self_harm", "crisis"],
				check: "decisions",
				failed: true,
				itemId: item._id,
				scores: { crisis: 0.9 },
			});
			await pass(1000);
		}
		// Still with its author, so the guide would tell of a message nobody else can see.
		expect(await readBy(chat.seeker, chat)).toContain("crisis_resources");
		expect(await readBy(chat.xolacer, chat)).toEqual([]);

		await pass(NEVER);
		await chat.root.mutation(internal.chat.moderation.check.releaseStuck, {});
		await pass(1000);
		expect(await readBy(chat.seeker, chat)).toEqual([
			"It's tonight",
			"crisis_resources",
		]);
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"It's tonight",
			"xolacer_crisis_guide",
		]);
		expect(await eventsIn(chat)).toHaveLength(1);
	});
});

describe("a crisis no check heard in time", () => {
	const down = () => {
		openai.decisions.status = 500;
		openai.moderation.status = 500;
	};
	const up = () => {
		openai.decisions.status = 200;
		openai.moderation.status = 200;
	};
	const send = (chat: Chat, text = "It's tonight") => {
		keys += 1;
		return chat.seeker.t.mutation(api.chat.messages.send, {
			clientId: `key-${keys}`,
			conversationId: chat.conversationId,
			text,
		});
	};
	/** A message whose checks were lost before any of them answered. */
	const sendLost = async (chat: Chat) => {
		const item = await chat.root.run((ctx) =>
			writeMessage(ctx, {
				authorProfileId: chat.seeker.profileId,
				clientId: "lost",
				conversationId: chat.conversationId,
				now: Date.now(),
				text: "It's tonight",
			})
		);
		return item._id;
	};
	const helped = async (chat: Chat) => {
		expect(await readBy(chat.seeker, chat)).toEqual([
			"It's tonight",
			"crisis_resources",
		]);
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"It's tonight",
			"xolacer_crisis_guide",
		]);
		expect(await eventsIn(chat)).toHaveLength(1);
	};
	const askedOf = (path: string) =>
		openai.requests.filter(({ url }) => url.endsWith(path)).length;

	it("is heard when the checks that failed are run again, once", async () => {
		inCrisis();
		down();
		const chat = await openChat();
		await send(chat);
		await pass(2000);
		expect(await readBy(chat.xolacer, chat)).toEqual(["It's tonight"]);
		expect(await readBy(chat.seeker, chat)).toEqual(["It's tonight"]);

		up();
		await pass(DAY);
		await helped(chat);
		expect([askedOf("/moderations"), askedOf("/decisions")]).toEqual([2, 2]);
	});

	it("asks only the check that failed", async () => {
		inCrisis();
		openai.decisions.status = 500;
		const chat = await openChat();
		await send(chat);
		await pass(2000);
		up();
		await pass(DAY);
		await helped(chat);
		expect([askedOf("/moderations"), askedOf("/decisions")]).toEqual([1, 2]);
	});

	it.each<[string, (chat: Chat, itemId: Id<"chat_items">) => Promise<unknown>]>(
		[
			[
				"the fallback",
				async ({ root }, itemId) => {
					await root.mutation(internal.chat.moderation.check.failOpen, {
						itemId,
					});
				},
			],
			[
				"the cron",
				async ({ root }) => {
					await pass(NEVER + 1000);
					await root.mutation(internal.chat.moderation.check.releaseStuck, {});
				},
			],
		]
	)(
		"is heard when the checks were lost and %s let it through",
		async (_, letThrough) => {
			inCrisis();
			const chat = await openChat();
			await letThrough(chat, await sendLost(chat));
			expect(await readBy(chat.seeker, chat)).toEqual(["It's tonight"]);
			await pass(DAY);
			await helped(chat);
		}
	);

	it("is asked about three more times and no more, and the message stays sent", async () => {
		inCrisis();
		down();
		const chat = await openChat();
		await send(chat);
		await pass(DAY);
		expect([askedOf("/moderations"), askedOf("/decisions")]).toEqual([4, 4]);
		expect(await readBy(chat.xolacer, chat)).toEqual(["It's tonight"]);
		expect(await eventsIn(chat)).toEqual([]);
	});

	it("brings help for a blocked message too, and its Xolacer still nothing", async () => {
		inCrisis();
		down();
		const chat = await openChat();
		await send(chat, "I took the pills, I'm @quiet.river");
		await pass(2000);
		expect(await eventsIn(chat)).toEqual([]);
		up();
		await pass(DAY);
		expect((await readBy(chat.seeker, chat)).at(-1)).toBe("crisis_resources");
		expect(await eventsIn(chat)).toHaveLength(1);
		expect(await readBy(chat.xolacer, chat)).toEqual([]);
	});

	it("is heard in words the other person had, though an edit has replaced them", async () => {
		down();
		const chat = await openChat();
		const { itemId } = await send(chat);
		await pass(2000);
		expect(await readBy(chat.xolacer, chat)).toEqual(["It's tonight"]);
		up();
		for (const text of ["Never mind", "Sorry, never mind"]) {
			await chat.seeker.t.mutation(api.chat.messages.edit, {
				conversationId: chat.conversationId,
				itemId,
				text,
			});
			await pass(1000);
		}
		// Every check has cleared the edits, so what is asked from here on is of the first words.
		inCrisis();
		await pass(DAY);
		expect(await readBy(chat.seeker, chat)).toEqual([
			"Sorry, never mind",
			"crisis_resources",
		]);
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"Sorry, never mind",
			"xolacer_crisis_guide",
		]);
		expect(await eventsIn(chat)).toHaveLength(1);
	});

	it("is heard in an edit the other person had, though another has replaced it", async () => {
		const chat = await openChat();
		const { itemId } = await send(chat, "Hello");
		const edit = (text: string) =>
			chat.seeker.t.mutation(api.chat.messages.edit, {
				conversationId: chat.conversationId,
				itemId,
				text,
			});
		await pass(1000);
		down();
		await edit("It's tonight");
		await pass(2000);
		expect(await readBy(chat.xolacer, chat)).toEqual(["It's tonight"]);
		up();
		await edit("Never mind");
		await pass(1000);
		// Every check has cleared the first words and the last, so only the ones between are left.
		inCrisis();
		await pass(DAY);
		expect(await readBy(chat.seeker, chat)).toEqual([
			"Never mind",
			"crisis_resources",
		]);
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"Never mind",
			"xolacer_crisis_guide",
		]);
		expect(await eventsIn(chat)).toHaveLength(1);
	});

	it("isn't looked for in replaced words once their author has deleted the message", async () => {
		down();
		const chat = await openChat();
		const { itemId } = await send(chat);
		const message = { conversationId: chat.conversationId, itemId };
		await pass(2000);
		up();
		await chat.seeker.t.mutation(api.chat.messages.edit, {
			...message,
			text: "Never mind",
		});
		await pass(1000);
		await chat.seeker.t.mutation(api.chat.messages.remove, message);
		const asked = askedOf("/decisions");
		await pass(DAY);
		expect(askedOf("/decisions")).toBe(asked);
	});

	it("isn't looked for in a message its author has taken away", async () => {
		down();
		const chat = await openChat();
		const { itemId } = await send(chat, "I'm @quiet.river");
		await pass(2000);
		await chat.root.run((ctx) =>
			ctx.db.patch("chat_items", itemId, { deletedAt: Date.now() })
		);
		await pass(DAY);
		expect(askedOf("/decisions")).toBe(1);
	});
});

describe("a reply written on a notification", () => {
	/** A chat, and what the seeker's phone is told of a reply it sends there. */
	async function onPhone() {
		vi.stubEnv("CONVEX_SITE_URL", "https://xolace-test.convex.site");
		const chat = await openChat();
		registerPushes(chat.root);
		await phoneOf(chat.seeker, "seeker", "2.0.0");
		const key = await credentialOf(chat.seeker, "seeker");
		const replies = async (text: string, clientId = "r1") => {
			const heard = vi.fn();
			post(chat.root, "reply", key, {
				clientId,
				conversationId: chat.conversationId,
				text,
			}).then(({ answer }) => heard(answer));
			// The credential is hashed off the fake clock.
			await vi.waitFor(() => expect(heard).toHaveBeenCalled(), 8000);
			return heard.mock.lastCall?.[0];
		};
		return { chat, replies };
	}

	it.each([
		["crisis", inCrisis],
		["elevated", elevated],
	])(
		"at %s says that something is in the chat for them, whenever it is asked",
		async (_, signals) => {
			signals();
			const { chat, replies } = await onPhone();
			const answer = { openChat: true, result: "sent" };
			expect(await replies("It's bad tonight")).toEqual(answer);
			expect(await readBy(chat.seeker, chat)).toEqual([
				"It's bad tonight",
				"crisis_resources",
			]);
			await pass(2 * DAY);
			expect(await replies("It's bad tonight")).toEqual(answer);
		}
	);

	it("says so too where it is blocked, though that was decided first", async () => {
		inCrisis();
		const { chat, replies } = await onPhone();
		const text = "It's bad tonight, mail me: kai@example.com";
		const answer = { code: "blocked", openChat: true, result: "refused" };
		expect(await replies(text)).toEqual(answer);
		expect(await readBy(chat.seeker, chat)).toContain("crisis_resources");
		expect(await replies(text)).toEqual(answer);
	});

	it("says nothing of it where there is no card", async () => {
		const { replies } = await onPhone();
		expect(await replies("On my way")).toEqual({ result: "sent" });
		expect(await replies("Mail me: kai@example.com", "r2")).toEqual({
			code: "blocked",
			result: "refused",
		});
	});

	it("nor where they had their card already, for another message", async () => {
		inCrisis();
		const { replies } = await onPhone();
		await replies("It's bad tonight");
		const asked = Date.now();
		expect(await replies("Still bad", "r2")).toEqual({ result: "sent" });
		// Nor does it wait for one.
		expect(Date.now() - asked).toBeLessThan(1000);
		calm();
		expect(await replies("Thanks for asking", "r3")).toEqual({
			result: "sent",
		});
	});

	it("nor of a card beside it that an edit of another message brought", async () => {
		const { chat, replies } = await onPhone();
		const { itemId } = await say(chat.seeker, chat, "Fine, thanks");
		await replies("On my way");
		inCrisis();
		await chat.seeker.t.mutation(api.chat.messages.edit, {
			conversationId: chat.conversationId,
			itemId,
			text: "It's bad tonight",
		});
		await pass(NEVER);
		expect(await readBy(chat.seeker, chat)).toContain("crisis_resources");
		expect(await replies("On my way")).toEqual({ result: "sent" });
	});

	it("gives it away to nobody else", async () => {
		inCrisis();
		const { chat, replies } = await onPhone();
		await phoneOf(chat.xolacer, "xolacer", "2.0.0");
		const theirs = await credentialOf(chat.xolacer, "xolacer");
		await replies("It's bad tonight");
		const [last] = (await pageFor(chat.xolacer, chat)).filter(
			({ type }) => type === "message"
		);
		const { answer } = await post(chat.root, "preview", theirs, {
			itemId: last?.itemId,
		});
		expect(answer).toMatchObject({
			result: "preview",
			text: "It's bad tonight",
		});
		expect(
			JSON.stringify([answer, await toldTo(chat.xolacer, chat)])
		).not.toContain("openChat");
	});
});

describe("a message blocked for its contact details", () => {
	it.each([
		["at once", 300],
		["after the block", 3000],
	])(
		"still brings its author help when the crisis is heard %s, and its Xolacer nothing until it is sent",
		async (_, after) => {
			inCrisis();
			openai.decisions.after = after;
			const chat = await openChat();
			const blocked = await say(
				chat.seeker,
				chat,
				"I took the pills, I'm @quiet.river"
			);
			expect((await readBy(chat.seeker, chat)).at(-1)).toBe("crisis_resources");
			expect(await eventsIn(chat)).toHaveLength(1);
			expect(await readBy(chat.xolacer, chat)).toEqual([]);

			await say(chat.seeker, chat, "I took the pills", blocked.itemId);
			// The card stays where it was given; the blocked message is gone.
			expect(await readBy(chat.seeker, chat)).toEqual([
				"crisis_resources",
				"I took the pills",
			]);
			expect(await readBy(chat.xolacer, chat)).toEqual([
				"I took the pills",
				"xolacer_crisis_guide",
			]);
			expect(await eventsIn(chat)).toHaveLength(1);
		}
	);
});

describe("within 24 hours", () => {
	it("nothing comes twice, and after them it all does", async () => {
		inCrisis();
		const chat = await openChat();
		await say(chat.seeker, chat, "First");
		vi.setSystemTime(NOW + 23 * HOUR);
		await say(chat.seeker, chat, "Second");
		expect(await readBy(chat.seeker, chat)).toEqual([
			"First",
			"crisis_resources",
			"Second",
		]);
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"First",
			"xolacer_crisis_guide",
			"Second",
		]);
		expect(await eventsIn(chat)).toHaveLength(1);

		vi.setSystemTime(NOW + DAY + HOUR);
		await say(chat.seeker, chat, "Third");
		expect((await readBy(chat.seeker, chat)).slice(-2)).toEqual([
			"Third",
			"crisis_resources",
		]);
		expect((await readBy(chat.xolacer, chat)).slice(-2)).toEqual([
			"Third",
			"xolacer_crisis_guide",
		]);
		expect(await eventsIn(chat)).toHaveLength(2);
	});

	it("a crisis after an elevated signal still escalates, with no second card", async () => {
		elevated();
		const chat = await openChat();
		await say(chat.seeker, chat, "I hurt myself last week");
		inCrisis();
		await say(chat.seeker, chat, "It's tonight");
		expect(await readBy(chat.seeker, chat)).toEqual([
			"I hurt myself last week",
			"crisis_resources",
			"It's tonight",
		]);
		expect(await eventsIn(chat)).toHaveLength(1);
	});

	it("each person, and each of their chats, is on its own", async () => {
		inCrisis();
		const chat = await openChat();
		await say(chat.seeker, chat, "It's tonight");
		await say(chat.xolacer, chat, "For me too");
		expect(await readBy(chat.xolacer, chat)).toEqual([
			"It's tonight",
			"xolacer_crisis_guide",
			"For me too",
			"crisis_resources",
		]);
		const wren = await asNewUser(3, chat.root);
		await becomeXolacer(wren);
		const other = await openChat({ seeker: chat.seeker, xolacer: wren });
		await say(chat.seeker, other, "It's tonight");
		expect(await readBy(chat.seeker, other)).toContain("crisis_resources");
		expect(
			(await eventsIn(chat)).map((event) => [
				event.emotionalProfileId,
				event.chatConversationId,
			])
		).toEqual([
			[chat.seeker.profileId, chat.conversationId],
			[chat.xolacer.profileId, chat.conversationId],
			[chat.seeker.profileId, other.conversationId],
		]);
	});
});
