// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../_generated/api";
import { blockOnStream, openChat } from "../../test/fixtures.helpers";
import type { SeededUser } from "../../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	rateLimiterMock,
} from "../../test/mocks.helpers";
import { writeMessage } from "../core/timeline";
// The fake clock doesn't wait for a job's module to load, so it is loaded already.
import "../../followUps/chatCrisis";
import { fakeOpenai, NEVER, openai } from "./openai.helpers";

vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../lib/rateLimits", () => rateLimiterMock());
vi.mock("../../posthog", () => posthogMock());

/** What was still being checked when the chat stopped taking messages (ADR 0017, plan §1.1). */

type Chat = Awaited<ReturnType<typeof openChat>>;

const { block, end, pickBackUp, rest } = api.xolacers.lifecycle;
const DAY = 86_400_000;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12) });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	fakeOpenai();
	return () => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	};
});

const send = ({ t }: SeededUser, { conversationId }: Chat, text = "Hi") =>
	t.mutation(api.chat.messages.send, { clientId: text, conversationId, text });
const edit = async ({ conversationId, seeker }: Chat, text: string) => {
	const [message] = await messagesFor(seeker, {
		conversationId,
	} as Chat);
	await seeker.t.mutation(api.chat.messages.edit, {
		conversationId,
		itemId: message.itemId,
		text,
	});
};
const stop = ({ conversationId, xolacer }: Chat, how: typeof rest) =>
	xolacer.t.mutation(how, { conversationId });

async function pageFor({ t }: SeededUser, { conversationId }: Chat) {
	const { page } = await t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return page.reverse();
}
const rowFor = async ({ t }: SeededUser) =>
	(await t.query(api.chat.reads.inbox, {}))[0];
const messagesFor = async (who: SeededUser, chat: Chat) =>
	(await pageFor(who, chat)).filter(({ type }) => type === "message");

/** All the other person is told, and what their live queries read. */
const noticedBy = async (who: SeededUser, chat: Chat) => ({
	conversation: await chat.root.run((ctx) =>
		ctx.db.get("chat_conversations", chat.conversationId)
	),
	inbox: await who.t.query(api.chat.reads.inbox, {}),
	items: await pageFor(who, chat),
	states: await chat.root.run((ctx) => ctx.db.query("chat_states").collect()),
});

const by =
	(how: typeof rest) =>
	(chat: Chat): Promise<unknown> =>
		stop(chat, how);

const HOW = [
	[
		"rested",
		by(rest),
		"resting",
		"The chat went to rest before this could be sent.",
	],
	["ended", by(end), "ended", "The chat ended before this could be sent."],
	[
		"was blocked",
		by(block),
		"ended",
		"The chat ended before this could be sent.",
	],
	[
		"was blocked on Stream, in their other chat,",
		blockOnStream,
		"ended",
		"The chat ended before this could be sent.",
	],
] as const;

/** Each way a message is let through while the chat is open. */
const DECIDERS: [string, () => void][] = [
	["every check cleared it", () => undefined],
	[
		"the time was up",
		() => {
			openai.moderation.after = NEVER;
			openai.decisions.after = NEVER;
		},
	],
	[
		"a check failed",
		() => {
			openai.decisions.status = 500;
		},
	],
];

describe.each(HOW)("in a chat that %s meanwhile", (_, how, reason, text) => {
	it.each(DECIDERS)(
		"a message never arrives, though %s, and its author keeps the words",
		async (__, set) => {
			set();
			const chat = await openChat();
			await send(chat.seeker, chat, "Hold on");
			await how(chat);
			const noticed = await noticedBy(chat.xolacer, chat);

			await pass(NEVER);
			expect(await noticedBy(chat.xolacer, chat)).toEqual(noticed);
			expect(await messagesFor(chat.xolacer, chat)).toEqual([]);
			expect(await messagesFor(chat.seeker, chat)).toMatchObject([
				{
					blocked: { reason, text },
					parts: [{ text: "Hold on" }],
					state: "blocked",
				},
			]);
			// The end came after it, and doesn't hide it from the one who wrote it.
			expect((await rowFor(chat.seeker))?.lastItem).toMatchObject({
				blocked: { reason },
			});
			expect((await rowFor(chat.xolacer))?.lastItem).toMatchObject({
				event: { kind: expect.any(String) },
			});
		}
	);

	it("a message whose checks never ran doesn't arrive with the cron either", async () => {
		const chat = await openChat();
		await chat.root.run((ctx) =>
			writeMessage(ctx, {
				authorProfileId: chat.seeker.profileId,
				clientId: "stuck",
				conversationId: chat.conversationId,
				now: Date.now(),
				text: "Hold on",
			})
		);
		await how(chat);
		const noticed = await noticedBy(chat.xolacer, chat);
		await pass(61_000);
		await chat.root.mutation(internal.chat.moderation.check.releaseStuck, {});
		await pass(NEVER);
		expect(await noticedBy(chat.xolacer, chat)).toEqual(noticed);
		expect(await messagesFor(chat.seeker, chat)).toMatchObject([
			{ blocked: { reason }, state: "blocked" },
		]);
		const verdicts = await chat.root.run((ctx) =>
			ctx.db.query("moderation_verdicts").collect()
		);
		// Xolace let nothing out, and found nothing wrong with it.
		expect(verdicts.map(({ decision }) => decision)).not.toContain("release");
		expect(verdicts.map(({ decision }) => decision)).not.toContain("block");
	});

	it("an edit never arrives, and the message says what it said", async () => {
		const chat = await openChat();
		await send(chat.seeker, chat, "First");
		await pass(NEVER);
		await edit(chat, "Second");
		await how(chat);
		const noticed = await noticedBy(chat.xolacer, chat);

		await pass(NEVER);
		expect(await noticedBy(chat.xolacer, chat)).toEqual(noticed);
		expect(await messagesFor(chat.seeker, chat)).toMatchObject([
			{
				edit: { blocked: { reason, text }, text: "Second" },
				parts: [{ text: "First" }],
				state: "released",
			},
		]);
	});

	it("a crisis is still heard: the writer's card and the alert, and nothing for the other", async () => {
		openai.decisions.answers = { crisis: 0.93, self_harm: 0.9 };
		const chat = await openChat();
		await send(chat.seeker, chat, "It's tonight");
		await how(chat);
		const noticed = await noticedBy(chat.xolacer, chat);

		await pass(NEVER);
		expect(await noticedBy(chat.xolacer, chat)).toEqual(noticed);
		const cards = (await pageFor(chat.seeker, chat)).map(
			({ card }) => card?.kind
		);
		expect(cards).toContain("crisis_resources");
		expect(
			await chat.root.run((ctx) => ctx.db.query("escalation_events").collect())
		).toMatchObject([{ source: "chat", triggerType: expect.any(String) }]);
	});
});

const sanctioned =
	(kind: "ban" | "restrict") =>
	({ root, seeker }: Chat): Promise<unknown> =>
		root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: Date.now(),
				kind,
				profileId: seeker.profileId,
				until: kind === "restrict" ? Date.now() + DAY : undefined,
			})
		);
/** Someone banned reads nothing, not even their own words, until staff lift it. */
const lifted = ({ root }: Chat) =>
	root.run(async (ctx) => {
		for (const { _id } of await ctx.db
			.query("moderation_restrictions")
			.collect()) {
			await ctx.db.patch("moderation_restrictions", _id, { liftedAt: 0 });
		}
	});

const STOPS = [
	[
		"the chat was locked",
		({ conversationId, root }: Chat): Promise<unknown> =>
			root.run((ctx) =>
				ctx.db.patch("chat_conversations", conversationId, { lock: { at: 0 } })
			),
		"locked",
		"Xolace stopped messages in this chat before this could be sent.",
	],
	[
		"its author was restricted",
		sanctioned("restrict"),
		"restricted",
		"You were stopped from sending messages before this could be sent.",
	],
	[
		"its author was banned",
		sanctioned("ban"),
		"banned",
		"Chat was closed on your account before this could be sent.",
	],
] as const;

describe.each(STOPS)("once %s meanwhile", (_, stops, reason, text) => {
	it.each(DECIDERS)("a message never arrives, though %s", async (__, set) => {
		set();
		const chat = await openChat();
		await send(chat.seeker, chat, "Hold on");
		await stops(chat);
		const noticed = await noticedBy(chat.xolacer, chat);

		await pass(NEVER);
		expect(await noticedBy(chat.xolacer, chat)).toEqual(noticed);
		expect(await messagesFor(chat.xolacer, chat)).toEqual([]);
		await lifted(chat);
		expect(await messagesFor(chat.seeker, chat)).toMatchObject([
			{ blocked: { reason, text }, parts: [{ text: "Hold on" }] },
		]);
	});

	it("an edit never arrives, and the message says what it said", async () => {
		const chat = await openChat();
		await send(chat.seeker, chat, "First");
		await pass(NEVER);
		await edit(chat, "Second");
		await stops(chat);
		const noticed = await noticedBy(chat.xolacer, chat);

		await pass(NEVER);
		expect(await noticedBy(chat.xolacer, chat)).toEqual(noticed);
		await lifted(chat);
		expect(await messagesFor(chat.seeker, chat)).toMatchObject([
			{
				edit: { blocked: { reason, text }, text: "Second" },
				parts: [{ text: "First" }],
			},
		]);
	});

	it("says that the chat ended, where it did", async () => {
		const chat = await openChat();
		await send(chat.seeker, chat, "Hold on");
		await stops(chat);
		await stop(chat, end);
		await pass(NEVER);
		await lifted(chat);
		expect(await messagesFor(chat.seeker, chat)).toMatchObject([
			{ blocked: { reason: "ended" } },
		]);
	});

	it("a crisis is still heard, and staff are told whether its writer could see a card", async () => {
		openai.decisions.answers = { crisis: 0.93, self_harm: 0.9 };
		const chat = await openChat();
		await send(chat.seeker, chat, "It's tonight");
		await stops(chat);
		const noticed = await noticedBy(chat.xolacer, chat);

		await pass(NEVER);
		expect(await noticedBy(chat.xolacer, chat)).toEqual(noticed);
		const isShown = reason !== "banned";
		expect(
			await chat.root.run((ctx) => ctx.db.query("escalation_events").collect())
		).toMatchObject([
			{ actionTaken: isShown ? "resources_shown" : "help_card_not_shown" },
		]);
		await lifted(chat);
		const cards = (await pageFor(chat.seeker, chat)).map(
			({ card }) => card?.kind
		);
		expect(cards.includes("crisis_resources")).toBe(isShown);
	});
});

it("goes out when the restriction on its author ran out meanwhile, or is the other's", async () => {
	const chat = await openChat();
	const day = sanctioned("restrict");
	await send(chat.seeker, chat, "Mine");
	await day(chat);
	await day({ ...chat, seeker: chat.xolacer });
	await chat.root.run(async (ctx) => {
		const [mine] = await ctx.db.query("moderation_restrictions").collect();
		await ctx.db.patch("moderation_restrictions", mine._id, {
			until: Date.now() + 1,
		});
	});
	await pass(NEVER);
	expect(await messagesFor(chat.xolacer, chat)).toHaveLength(1);
});

it("goes out when the chat is picked back up before it is decided on", async () => {
	openai.decisions.after = 500;
	const chat = await openChat();
	await chat.seeker.t.mutation(api.age.declarations.declare, {
		dateOfBirth: "1990-05-01",
		platform: "ios",
		promptVersion: "xolacer_chat.v1",
		surface: "xolacer_chat",
	});
	await send(chat.seeker, chat);
	await stop(chat, rest);
	await stop(chat, pickBackUp);
	await pass(NEVER);
	expect(await messagesFor(chat.xolacer, chat)).toHaveLength(1);
});

it("doesn't bring back a chat that the seeker had archived, once its Xolacer blocked them", async () => {
	const chat = await openChat();
	await send(chat.xolacer, chat, "Hold on");
	await chat.seeker.t.mutation(api.chat.states.archive, {
		conversationId: chat.conversationId,
	});
	await stop(chat, block);
	await pass(NEVER);
	expect(await chat.seeker.t.query(api.chat.reads.inbox, {})).toEqual([]);
	expect(
		await chat.seeker.t.query(api.chat.reads.archivedCount, {})
	).toMatchObject({ count: 1 });
});

describe("a crisis, once the seeker blocked the Xolacer", () => {
	it.each([
		["seeker", "resources_shown"],
		// The chat went before their help card could.
		["xolacer", "help_card_not_shown"],
	] as const)(
		"still reaches staff from the %s's words, with what they were shown",
		async (side, actionTaken) => {
			openai.decisions.answers = { crisis: 0.93, self_harm: 0.9 };
			const chat = await openChat();
			await send(chat[side], chat, "It's tonight");
			await chat.seeker.t.mutation(block, {
				conversationId: chat.conversationId,
			});
			await pass(NEVER);
			expect(
				await chat.root.run((ctx) =>
					ctx.db.query("escalation_events").collect()
				)
			).toMatchObject([
				{
					actionTaken,
					emotionalProfileId: chat[side].profileId,
					resourcesPresented: [],
					source: "chat",
				},
			]);
		}
	);
});
