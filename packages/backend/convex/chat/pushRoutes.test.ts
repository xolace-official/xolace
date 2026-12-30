// @vitest-environment edge-runtime
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { asAdmin, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { PUSH_CLOCK } from "../test/push.helpers";
import {
	type Chat,
	credentialOf,
	openOther,
	openChat as openPlainChat,
	post,
	preview,
	release,
	said,
	stopSeeker,
	write,
} from "../test/pushRoutes.helpers";
import { type CheckedKey, checkedBy } from "./core/checked";
import { blockMessage, messageById, releaseMessage } from "./core/delivery";
import { blockEdit, releaseEdit, writeEdit } from "./core/edits";
import { lock } from "./core/lock";
import { hideMessage } from "./core/removal";
import { givePrivateCard } from "./core/timeline";
import { CHECKS, recordVerdict } from "./moderation/verdicts";
import { GOOD_FOR_MS, hashOf } from "./previewCredential";

const h = vi.hoisted(() => ({
	/** What the check does with a message as it is sent. Unless it is told, it holds it. */
	check: undefined as
		| ((ctx: MutationCtx, key: CheckedKey) => Promise<unknown>)
		| undefined,
	/** Marking the chat read breaks. */
	readingBreaks: false,
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: (ctx: MutationCtx, key: CheckedKey) => h.check?.(ctx, key),
}));
vi.mock("./reads", async (original) => {
	const real = await original<typeof import("./reads")>();
	return {
		...real,
		readThrough: (...args: Parameters<typeof real.readThrough>) =>
			h.readingBreaks
				? Promise.reject(new Error("It broke"))
				: real.readThrough(...args),
	};
});

const MINUTE = 60_000;
const FALLBACK = { answer: { result: "fallback" }, status: 200 };

async function openChat() {
	const chat = await openPlainChat();
	registerRateLimiter(chat.root);
	return chat;
}

/** What the seeker's phone is told of it. */
const seekerSees = ({ root, seekerKey }: Chat, itemId: string) =>
	preview(root, seekerKey, itemId);
const textOf = async (chat: Chat, itemId: string) =>
	(await seekerSees(chat, itemId)).answer.text;

/** The message's row, for what only the core does to one. */
const withItem = <T>(
	{ root }: Chat,
	itemId: Id<"chat_items">,
	run: (
		ctx: MutationCtx,
		item: NonNullable<Awaited<ReturnType<typeof messageById>>>
	) => Promise<T>
) =>
	root.run(async (ctx) => {
		const item = await messageById(ctx, itemId);
		if (!item) {
			throw new Error("The message is gone");
		}
		return await run(ctx, item);
	});

const setPreviews = (
	{ t }: SeededUser,
	notificationChatPreviews: "name_only" | "none"
) => t.mutation(api.preferences.update, { notificationChatPreviews });

beforeEach(() => {
	vi.useFakeTimers({
		now: Date.UTC(2026, 11, 29, 12),
		toFake: [...PUSH_CLOCK],
	});
	h.check = undefined;
	h.readingBreaks = false;
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("CONVEX_SITE_URL", "https://xolace-test.convex.site");
	return () => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("the preview route", () => {
	it("tells who wrote, with their picture, and what", async () => {
		const chat = await openChat();
		await chat.root.run(async (ctx) => {
			const river = await ctx.db
				.query("xolacer_profiles")
				.filter((q) =>
					q.eq(q.field("emotionalProfileId"), chat.xolacer.profileId)
				)
				.first();
			if (river) {
				await ctx.db.patch("xolacer_profiles", river._id, {
					photoUrl: "https://example.com/river.png",
				});
			}
		});
		const itemId = await said(chat, "How was the walk?");
		expect(await seekerSees(chat, itemId)).toEqual({
			answer: {
				avatarUrl: "https://example.com/river.png",
				canReply: true,
				conversationId: chat.conversationId,
				result: "preview",
				senderName: "River",
				text: "How was the walk?",
			},
			status: 200,
		});
	});

	it("tells a Xolacer their seeker's camper name", async () => {
		const chat = await openChat();
		const itemId = await write(chat.seeker, chat.conversationId, "Long.");
		await release(chat.root, itemId);
		const { answer } = await preview(chat.root, chat.xolacerKey, itemId);
		expect(answer).toMatchObject({ senderName: "Camper AB12", text: "Long." });
	});

	it("says less where they chose that", async () => {
		const chat = await openChat();
		const itemId = await said(chat);
		const least = {
			canReply: true,
			conversationId: chat.conversationId,
			result: "preview",
		};
		await setPreviews(chat.seeker, "name_only");
		expect((await seekerSees(chat, itemId)).answer).toEqual({
			...least,
			senderName: "River",
		});
		await setPreviews(chat.seeker, "none");
		expect((await seekerSees(chat, itemId)).answer).toEqual(least);
	});

	it("cuts a long message, and never tells what one replies to", async () => {
		const chat = await openChat();
		const long = await said(chat, "a".repeat(4000));
		expect(await textOf(chat, long)).toBe(`${"a".repeat(300)}…`);

		const { itemId } = await chat.xolacer.t.mutation(api.chat.messages.send, {
			clientId: "reply",
			conversationId: chat.conversationId,
			quoteOf: long,
			text: "I meant this",
		});
		await release(chat.root, itemId);
		expect(await textOf(chat, itemId)).toBe("I meant this");
	});

	it("shows an edited message as it was last released", async () => {
		const chat = await openChat();
		const itemId = await said(chat, "First");
		const edit = (text: string) =>
			withItem(chat, itemId, (ctx, item) =>
				writeEdit(ctx, item, { now: Date.now(), text })
			);
		const blocked = await edit("Blocked");
		expect(await textOf(chat, itemId)).toBe("First");
		await chat.root.run((ctx) => blockEdit(ctx, blocked, "other"));
		expect(await textOf(chat, itemId)).toBe("First");
		const second = await edit("Second");
		await chat.root.run((ctx) => releaseEdit(ctx, second, Date.now()));
		expect(await textOf(chat, itemId)).toBe("Second");
	});

	it("says that there is something new where a message has no words", async () => {
		const chat = await openChat();
		const itemId = await said(chat);
		await chat.root.run((ctx) =>
			ctx.db.patch("chat_items", itemId, { parts: [] })
		);
		expect(await textOf(chat, itemId)).toBe("Sent you something new");
	});

	it("offers a reply only while they can send", async () => {
		const chat = await openChat();
		const itemId = await said(chat);
		await stopSeeker(chat, "restrict");
		expect((await seekerSees(chat, itemId)).answer).toMatchObject({
			canReply: false,
			text: "Hello there",
		});
	});

	it("changes nothing, so it isn't read and nobody is told", async () => {
		const chat = await openChat();
		const itemId = await said(chat);
		const rows = () =>
			chat.root.run(async (ctx) => ({
				conversations: await ctx.db.query("chat_conversations").collect(),
				items: await ctx.db.query("chat_items").collect(),
				states: await ctx.db.query("chat_states").collect(),
			}));
		const before = await rows();
		expect((await seekerSees(chat, itemId)).answer.result).toBe("preview");
		expect(await rows()).toEqual(before);
	});
});

/** What the seeker may not be shown, and must not be told apart. */
const UNSHOWN: Record<string, (chat: Chat) => Promise<string>> = {
	"a card for them alone": async (chat) => {
		const beside = await said(chat);
		await withItem(chat, beside, (ctx, item) =>
			givePrivateCard(ctx, {
				beside: item,
				card: { kind: "crisis_resources", resources: [] },
				fallbackText: "Help",
				now: Date.now(),
				to: chat.seeker.profileId,
			})
		);
		const card = await chat.root.run((ctx) =>
			ctx.db
				.query("chat_items")
				.filter((q) => q.eq(q.field("type"), "card"))
				.first()
		);
		return card?._id ?? "";
	},
	"a message from a chat Xolace locked": async (chat) => {
		const itemId = await said(chat);
		await chat.root.run((ctx) =>
			lock(ctx, chat.conversationId, { at: Date.now() })
		);
		return itemId;
	},
	"a message that is held": (chat) => write(chat.xolacer, chat.conversationId),
	"a message that was blocked": async (chat) => {
		const itemId = await write(chat.xolacer, chat.conversationId);
		await chat.root.run((ctx) => blockMessage(ctx, itemId, "other"));
		return itemId;
	},
	"a message that was deleted": async (chat) => {
		const itemId = await said(chat);
		await chat.xolacer.t.mutation(api.chat.messages.remove, {
			conversationId: chat.conversationId,
			itemId,
		});
		return itemId;
	},
	"a message Xolace hid": async (chat) => {
		const itemId = await said(chat);
		await withItem(chat, itemId, (ctx, item) =>
			hideMessage(ctx, item, { now: Date.now() })
		);
		return itemId;
	},
	"an announcement": async ({ root }) => {
		await asAdmin(9, root).mutation(api.admin.announcements.publish, {
			clientId: "a1",
			text: "News",
		});
		const news = await root.run((ctx) =>
			ctx.db.query("chat_items").order("desc").first()
		);
		return news?._id ?? "";
	},
	"an event": async ({ root }) => {
		const event = await root.run((ctx) =>
			ctx.db
				.query("chat_items")
				.filter((q) => q.eq(q.field("type"), "event"))
				.first()
		);
		return event?._id ?? "";
	},
	"no id at all": () => Promise.resolve("not an id"),
	"someone from another chat's": async (chat) => {
		const other = await openOther(chat);
		return await said(other);
	},
	"something from another table": (chat) =>
		Promise.resolve(chat.conversationId),
	"their own": async (chat) => {
		const itemId = await write(chat.seeker, chat.conversationId);
		await release(chat.root, itemId);
		return itemId;
	},
	"what was sent before the chat ended": async (chat) => {
		const itemId = await said(chat);
		await chat.xolacer.t.mutation(api.xolacers.lifecycle.end, {
			conversationId: chat.conversationId,
		});
		return itemId;
	},
	"what was sent before they blocked them": async (chat) => {
		const itemId = await said(chat);
		await chat.seeker.t.mutation(api.xolacers.lifecycle.block, {
			conversationId: chat.conversationId,
		});
		return itemId;
	},
};

describe("the preview route says the same", () => {
	it.each(Object.entries(UNSHOWN))("of %s", async (_, itemIn) => {
		const chat = await openChat();
		const itemId = await itemIn(chat);
		expect(itemId).not.toBe("");
		expect(await seekerSees(chat, itemId)).toEqual(FALLBACK);
	});

	it.each([
		["no JSON", "{"],
		["nothing", ""],
		["null", null],
		["a list", ["x"]],
		["no item", {}],
		["a number", { itemId: 7 }],
		["half an emoji", { itemId: "\ud83d" }],
		["far too much", { itemId: "x".repeat(300_000) }],
	])("given %s", async (_, body) => {
		const { root, seekerKey } = await openChat();
		expect(await post(root, "preview", seekerKey, body)).toEqual(FALLBACK);
	});

	it("and ignores what it doesn't know", async () => {
		const chat = await openChat();
		const itemId = await said(chat);
		const { answer } = await post(chat.root, "preview", chat.seekerKey, {
			itemId,
			later: { on: true },
		});
		expect(answer.result).toBe("preview");
	});
});

const letsThrough: typeof h.check = (ctx, { itemId }) =>
	releaseMessage(ctx, itemId, Date.now());
/** What each of the three checks found, and the block that came of it. */
async function blocks(ctx: MutationCtx, { itemId }: CheckedKey) {
	await blockMessage(ctx, itemId, "threat");
	const checked = await checkedBy(ctx, { itemId });
	for (const source of CHECKS) {
		if (checked) {
			await recordVerdict(ctx, checked, {
				categories: [],
				decision: "block",
				scores: {},
				source,
			});
		}
	}
}

const REPLY = { clientId: "r1", text: "On my way" };
const SENT = { answer: { result: "sent" }, status: 200 };
const refusal = (code: string, status = 200) => ({
	answer: { code, result: "refused" },
	status,
});

/** The seeker answers from the notification. */
const reply = (chat: Chat, more: object = {}) =>
	post(chat.root, "reply", chat.seekerKey, {
		conversationId: chat.conversationId,
		...REPLY,
		...more,
	});

/** Not the fake one: this is set before any test starts it. */
const realTimeout = setTimeout;
/**
 * Lets the fake time go by until this is so. Not all at once: the credential is hashed on the real
 * clock, and a wait that begins after the time has gone by would never end.
 */
async function timePasses(until: () => boolean | Promise<boolean>) {
	while (!(await until())) {
		await vi.advanceTimersByTimeAsync(250);
		await new Promise((resolve) => realTimeout(resolve, 1));
	}
}
async function inTime<T>(answer: Promise<T>): Promise<T> {
	let isHere = false;
	const seen = () => {
		isHere = true;
	};
	answer.then(seen, seen);
	await timePasses(() => isHere);
	return answer;
}

/** What the seeker wrote, the oldest first. */
const written = ({ root, seeker }: Chat) =>
	root.run(async (ctx) =>
		(await ctx.db.query("chat_items").collect())
			.filter(({ authorProfileId }) => authorProfileId === seeker.profileId)
			.map(({ parts, state }) => [parts[0]?.text, state])
	);
const unreadOf = async ({ seeker }: Chat) =>
	(await seeker.t.query(api.chat.reads.inbox, {})).find(
		({ kind }) => kind === "xolacer_chat"
	)?.unread;

describe("the reply route", () => {
	it("sends it, and says so once the other person has it", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		expect(await reply(chat)).toEqual(SENT);
		expect(await written(chat)).toEqual([["On my way", "released"]]);
	});

	it("waits a little for the check", async () => {
		const chat = await openChat();
		const answered = reply(chat);
		await timePasses(async () => (await written(chat)).length > 0);
		await chat.root.run(async (ctx) => {
			const held = await ctx.db.query("chat_items").order("desc").first();
			return held && (await releaseMessage(ctx, held._id, Date.now()));
		});
		expect(await inTime(answered)).toEqual(SENT);
	});

	it("says when the check blocked it", async () => {
		const chat = await openChat();
		h.check = blocks;
		expect(await reply(chat)).toEqual(refusal("blocked"));
		expect(await written(chat)).toEqual([["On my way", "blocked"]]);
	});

	it("says when the check is still at it, and how that went to whoever asks again", async () => {
		const chat = await openChat();
		expect(await inTime(reply(chat))).toEqual({
			answer: { result: "checking" },
			status: 200,
		});
		await chat.root.run(async (ctx) => {
			const held = await ctx.db.query("chat_items").order("desc").first();
			return held && (await blocks(ctx, { itemId: held._id }));
		});
		expect(await reply(chat)).toEqual(refusal("blocked"));
		expect(await written(chat)).toHaveLength(1);
	});

	it("says nothing of a help card while the check is still at it", async () => {
		const chat = await openChat();
		h.check = async (ctx, { itemId }) => {
			const checked = await checkedBy(ctx, { itemId });
			if (checked) {
				await recordVerdict(ctx, checked, {
					categories: ["self_harm"],
					decision: "none",
					scores: {},
					source: "moderation",
				});
				await givePrivateCard(ctx, {
					beside: checked.item,
					card: { kind: "crisis_resources", resources: [] },
					fallbackText: "Help is here",
					now: Date.now(),
					to: chat.seeker.profileId,
				});
			}
		};
		const { answer } = await inTime(reply(chat));
		expect(answer).toEqual({ result: "checking" });
	});

	it("sends it once however often it is asked, even after they can send no more", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		await reply(chat);
		await chat.xolacer.t.mutation(api.xolacers.lifecycle.end, {
			conversationId: chat.conversationId,
		});
		expect(await reply(chat)).toEqual(SENT);
		expect(await written(chat)).toHaveLength(1);
	});

	it("doesn't take someone else's key for theirs", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		await chat.xolacer.t.mutation(api.chat.messages.send, {
			conversationId: chat.conversationId,
			...REPLY,
		});
		expect(await reply(chat)).toEqual(SENT);
		expect(await written(chat)).toHaveLength(1);
	});

	it("is the same message the app would send with that key", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		await reply(chat);
		await chat.seeker.t.mutation(api.chat.messages.send, {
			conversationId: chat.conversationId,
			...REPLY,
		});
		expect(await written(chat)).toHaveLength(1);
	});
});

/** What can come between a reply that was taken and the phone asking again. */
const SINCE: Record<string, (chat: Chat) => Promise<unknown>> = {
	"chat was switched off": () =>
		Promise.resolve(vi.stubEnv("CHAT_V1_LIVE", "false")),
	"they asked too often": async (chat) => {
		for (let n = 0; n < 25; n += 1) {
			await post(chat.root, "reply", chat.seekerKey, "{");
		}
		expect((await reply(chat, { clientId: "r2" })).status).toBe(429);
	},
	"they have to be checked": ({ root, seeker }) =>
		root.run((ctx) =>
			ctx.db.insert("moderation_sign_in_checks", {
				askedAt: Date.now(),
				profileId: seeker.profileId,
				waitsUntil: Date.now() + MINUTE,
			})
		),
};

describe("a reply that was taken is never called unsent", () => {
	it.each(Object.entries(SINCE))("though %s", async (_, happens) => {
		const chat = await openChat();
		h.check = letsThrough;
		await reply(chat);
		h.check = blocks;
		await reply(chat, { clientId: "blocked" });
		await happens(chat);
		expect(await reply(chat)).toEqual(SENT);
		expect(await reply(chat, { clientId: "blocked" })).toEqual(
			refusal("blocked")
		);
		expect(await written(chat)).toHaveLength(2);
	});

	it("but a dead credential is told nothing, and the app's own send finds it", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		await reply(chat);
		await credentialOf(chat.seeker, "seeker");
		expect(await reply(chat)).toEqual(refusal("unauthorized", 401));
		const { state } = await chat.seeker.t.mutation(api.chat.messages.send, {
			conversationId: chat.conversationId,
			...REPLY,
		});
		expect(state).toBe("released");
		expect(await written(chat)).toHaveLength(1);
	});

	it("nor is anyone told of another person's", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		await chat.xolacer.t.mutation(api.chat.messages.send, {
			conversationId: chat.conversationId,
			...REPLY,
		});
		vi.stubEnv("CHAT_V1_LIVE", "false");
		expect(await reply(chat)).toEqual(refusal("not_now"));
	});

	it("and can be asked about 60 times a minute", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		await reply(chat);
		for (let n = 0; n < 60; n += 1) {
			expect(await reply(chat)).toEqual(SENT);
		}
		expect((await reply(chat)).status).toBe(429);
		// It leaves what they write next alone.
		expect(await reply(chat, { clientId: "r2" })).toEqual(SENT);
	});
});

describe("a reply marks the chat read", () => {
	it("up to the message on the notification, and no further", async () => {
		const chat = await openChat();
		const itemId = await said(chat);
		await said(chat, "And another");
		h.check = letsThrough;
		// With the number for the app's icon now, which nothing else tells a closed app.
		expect((await reply(chat, { itemId })).answer).toEqual({
			badge: 1,
			result: "sent",
		});
		expect(await unreadOf(chat)).toBe(1);
	});

	it.each([
		["no message is named", undefined],
		["it names something that isn't one", "not an id"],
		["it names no text", 7],
	])("not at all when %s", async (_, itemId) => {
		const chat = await openChat();
		await said(chat);
		h.check = letsThrough;
		expect(await reply(chat, { itemId })).toEqual(SENT);
		expect(await unreadOf(chat)).toBe(1);
	});

	it("and leaves it marked as unread, where they have marked it since", async () => {
		const chat = await openChat();
		const itemId = await said(chat);
		const { conversationId, seeker } = chat;
		await seeker.t.mutation(api.chat.reads.markRead, {
			conversationId,
			throughItemId: itemId,
		});
		await seeker.t.mutation(api.chat.reads.markUnread, { conversationId });
		h.check = letsThrough;
		await reply(chat, { itemId });
		const row = (await seeker.t.query(api.chat.reads.inbox, {})).find(
			(one) => one.conversationId === conversationId
		);
		expect(row?.markedUnread).toBe(true);
	});

	it("and no other chat of theirs", async () => {
		const chat = await openChat();
		const other = await openOther(chat, chat.seeker);
		const itemId = await said(other);
		h.check = letsThrough;
		await reply(chat, { itemId });
		const inbox = await chat.seeker.t.query(api.chat.reads.inbox, {});
		expect(
			inbox.find((row) => row.conversationId === other.conversationId)?.unread
		).toBe(1);
	});

	it("only once the other person has it", async () => {
		const chat = await openChat();
		const itemId = await said(chat);
		const receipt = () =>
			chat.xolacer.t.query(api.chat.reads.thread, {
				conversationId: chat.conversationId,
			});
		const before = await receipt();
		h.check = blocks;
		await reply(chat, { itemId });
		h.check = undefined;
		await inTime(reply(chat, { clientId: "r2", itemId }));
		expect(await unreadOf(chat)).toBe(1);
		expect(await receipt()).toEqual(before);
	});
});

it("tells the truth about a reply that was sent, though what comes after breaks", async () => {
	const chat = await openChat();
	const itemId = await said(chat);
	vi.spyOn(console, "error").mockReturnValue();
	h.check = letsThrough;
	h.readingBreaks = true;
	expect(await reply(chat, { itemId })).toEqual(SENT);
});

/** Why the composer is closed to the seeker. */
const CLOSED: Record<string, (chat: Chat) => Promise<unknown>> = {
	"has ended": ({ conversationId, xolacer }) =>
		xolacer.t.mutation(api.xolacers.lifecycle.end, { conversationId }),
	"is locked": ({ conversationId, root }) =>
		root.run((ctx) => lock(ctx, conversationId, { at: Date.now() })),
	"is resting": ({ conversationId, xolacer }) =>
		xolacer.t.mutation(api.xolacers.lifecycle.rest, { conversationId }),
	"is with someone they blocked": ({ conversationId, seeker }) =>
		seeker.t.mutation(api.xolacers.lifecycle.block, { conversationId }),
	"is with someone who blocked them": ({ conversationId, xolacer }) =>
		xolacer.t.mutation(api.xolacers.lifecycle.block, { conversationId }),
	"isn't open to them, as they are restricted": (chat) =>
		stopSeeker(chat, "restrict"),
};

describe("the reply route refuses", () => {
	it.each(Object.entries(CLOSED))("where the chat %s", async (_, close) => {
		const chat = await openChat();
		h.check = letsThrough;
		await close(chat);
		expect(await reply(chat)).toEqual(refusal("cant_send"));
		expect(await written(chat)).toEqual([]);
	});

	it("a chat that isn't theirs, or isn't one", async () => {
		const chat = await openChat();
		const other = await openOther(chat);
		for (const conversationId of [other.conversationId, "not an id"]) {
			expect(await reply(chat, { conversationId })).toEqual(
				refusal("cant_send")
			);
		}
	});

	it("while chat is off, or they are still to be checked, and says to wait", async () => {
		const chat = await openChat();
		const logged = vi.spyOn(console, "error").mockReturnValue();
		vi.stubEnv("CHAT_V1_LIVE", "false");
		expect(await reply(chat)).toEqual(refusal("not_now"));
		vi.stubEnv("CHAT_V1_LIVE", "true");
		await chat.root.run((ctx) =>
			ctx.db.insert("moderation_sign_in_checks", {
				askedAt: Date.now(),
				profileId: chat.seeker.profileId,
				waitsUntil: Date.now() + MINUTE,
			})
		);
		expect(await reply(chat)).toEqual(refusal("not_now"));
		expect(await written(chat)).toEqual([]);
		// Nothing broke.
		expect(logged).not.toHaveBeenCalled();
	});

	it.each([
		["no words", { text: " \n" }],
		["too many words", { text: "a".repeat(4001) }],
		["words that aren't text", { text: 7 }],
		["half an emoji", { text: "\ud83d" }],
		["no key", { clientId: "" }],
		["a key that is too long", { clientId: "k".repeat(101) }],
		["a key that isn't text", { clientId: null }],
		["a chat that isn't text", { conversationId: {} }],
		["far too much", { more: "x".repeat(300_000) }],
	])("%s", async (_, more) => {
		const chat = await openChat();
		expect(await reply(chat, more)).toEqual(refusal("invalid", 400));
		expect(await written(chat)).toEqual([]);
	});

	it("a body that isn't JSON", async () => {
		const { root, seekerKey } = await openChat();
		for (const body of ["{", "", "null", "[]"]) {
			expect(await post(root, "reply", seekerKey, body)).toEqual(
				refusal("invalid", 400)
			);
		}
	});

	it("other words under a key it has had", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		await reply(chat);
		expect(await reply(chat, { text: "Something else" })).toEqual(
			refusal("invalid", 400)
		);
	});

	it("when something breaks, and logs nothing of it", async () => {
		const chat = await openChat();
		const logged = vi.spyOn(console, "error").mockReturnValue();
		h.check = () => Promise.reject(new Error("It broke on: On my way"));
		expect(await reply(chat)).toEqual(refusal("not_now"));
		expect(logged).toHaveBeenCalled();
		// Convex logs what a mutation throws, whoever catches it.
		const thrown = await chat.root
			.mutation(internal.chat.pushRoutes.reply, {
				...REPLY,
				conversationId: chat.conversationId,
				hash: await hashOf(chat.seekerKey),
			})
			.catch((error: Error) => error);
		expect(thrown).toMatchObject({ message: "A reply broke" });
		expect(thrown).not.toHaveProperty("cause");
		const words = JSON.stringify(logged.mock.calls);
		for (const secret of [REPLY.text, chat.seekerKey, chat.conversationId]) {
			expect(words).not.toContain(secret);
		}
	});
});

describe("both routes", () => {
	it("answer plainly when something breaks before they know who asks", async () => {
		// Without the rate limits' own component.
		const chat = await openPlainChat();
		vi.spyOn(console, "error").mockReturnValue();
		expect(await seekerSees(chat, "anything")).toEqual(FALLBACK);
		expect(await reply(chat)).toEqual(refusal("not_now"));
	});

	it.each(["preview", "reply"] as const)(
		"of which %s refuses whoever shows no credential of a phone",
		async (route) => {
			const { root, seekerKey } = await openChat();
			for (const credential of [
				null,
				"",
				"short",
				`${seekerKey}x`,
				"x".repeat(43),
				"\u00e9".repeat(43),
			]) {
				expect(await post(root, route, credential, "{")).toEqual(
					refusal("unauthorized", 401)
				);
			}
			const { status } = await root.fetch(`/chat/push/${route}`, {
				headers: { Authorization: `Bearer ${seekerKey}` },
				method: "POST",
			});
			expect(status).toBe(401);
		}
	);

	it.each(["preview", "reply"] as const)(
		"of which %s refuses a credential grown old, until the app asks for a new one",
		async (route) => {
			const chat = await openChat();
			const ask = (credential = chat.seekerKey) =>
				post(chat.root, route, credential, "{");
			vi.setSystemTime(Date.now() + GOOD_FOR_MS - MINUTE);
			expect((await ask()).status).not.toBe(401);
			vi.setSystemTime(Date.now() + MINUTE);
			expect(await ask()).toEqual(refusal("unauthorized", 401));
			const renewed = await credentialOf(chat.seeker, "seeker");
			expect((await ask(renewed)).status).not.toBe(401);
		}
	);

	it("reads a body that comes in pieces, though a letter is split over two", async () => {
		const chat = await openChat();
		h.check = letsThrough;
		const { conversationId, root, seekerKey } = chat;
		const bytes = new TextEncoder().encode(
			JSON.stringify({ ...REPLY, conversationId, text: "🌱" })
		);
		const init = {
			body: new ReadableStream({
				start(controller) {
					for (const byte of bytes) {
						controller.enqueue(Uint8Array.of(byte));
					}
					controller.close();
				},
			}),
			duplex: "half",
			headers: { Authorization: `Device ${seekerKey}` },
			method: "POST",
		};
		const response = await root.fetch("/chat/push/reply", init);
		expect(response.status).toBe(200);
		expect(await written(chat)).toEqual([["🌱", "released"]]);
	});

	it.each<["preview" | "reply", boolean, number]>([
		["preview", true, 200],
		["reply", true, 400],
		["reply", false, 401],
	])(
		"%s reads no more of a huge body than it needs (one it knows: %s)",
		async (route, known, status) => {
			const { root, seekerKey } = await openChat();
			let given = 0;
			const body = new ReadableStream({
				pull(controller) {
					given += 1;
					controller.enqueue(new Uint8Array(64 * 1024).fill(32));
					if (given === 200) {
						controller.close();
					}
				},
			});
			const init = {
				body,
				duplex: "half",
				headers: {
					Authorization: `Device ${known ? seekerKey : "x".repeat(43)}`,
				},
				method: "POST",
			};
			const response = await root.fetch(`/chat/push/${route}`, init);
			expect(response.status).toBe(status);
			expect(given).toBeLessThan(10);
		}
	);

	it.each([
		["preview", 120],
		["reply", 20],
	] as const)(
		"count what one phone asks: %s takes %i a minute",
		async (route, most) => {
			const chat = await openChat();
			const ask = (credential = chat.seekerKey) =>
				post(chat.root, route, credential, "{");
			for (let n = 0; n < most; n += 1) {
				expect((await ask()).status).not.toBe(429);
			}
			// Partway to the next one, where the limiter says a fraction of a millisecond.
			vi.setSystemTime(Date.now() + 25);
			const { answer, status } = await ask();
			expect(status).toBe(429);
			expect(answer).toEqual({
				code: "rate_limited",
				result: "refused",
				retryAfter: expect.any(Number),
			});
			expect(Number.isInteger(answer.retryAfter)).toBe(true);
			// Nobody else's phone, nor the other route.
			expect((await ask(chat.xolacerKey)).status).not.toBe(429);
			const other = route === "preview" ? "reply" : "preview";
			expect(
				(await post(chat.root, other, chat.seekerKey, "{")).status
			).not.toBe(429);
			vi.setSystemTime(Date.now() + MINUTE);
			expect((await ask()).status).not.toBe(429);
		}
	);

	it("count a reply as a message too", async () => {
		const chat = await openChat();
		for (let n = 0; n < 20; n += 1) {
			await write(chat.seeker, chat.conversationId);
		}
		expect(await reply(chat)).toEqual({
			answer: {
				code: "rate_limited",
				result: "refused",
				retryAfter: expect.any(Number),
			},
			status: 429,
		});
	});
});
