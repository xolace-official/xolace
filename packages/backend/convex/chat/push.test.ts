// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { pushNotifications } from "../lib/pushNotifications";
import { stopped } from "../test/asking.helpers";
import { openChat as openPlainChat } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import {
	PUSH_CLOCK,
	phoneOf,
	registerPushes,
	runPushes,
	takePushes,
} from "../test/push.helpers";

import { blockMessage, messageById } from "./core/delivery";
import { lock } from "./core/lock";
import { hideMessage } from "./core/removal";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());

type Chat = Awaited<ReturnType<typeof openPlainChat>>;

/** The seeker is "Camper AB12", with a v1 phone and an old one. The Xolacer is "River". */
async function openChat() {
	const chat = await openPlainChat();
	registerPushes(chat.root);
	await phoneOf(chat.seeker, "seeker-new", "2.0.0");
	await phoneOf(chat.seeker, "seeker-old");
	await phoneOf(chat.xolacer, "xolacer-new", "2.0.0");
	await runPushes(chat.root);
	for (const phone of ["seeker-new", "seeker-old"]) {
		await takePushes(chat.root, phone);
	}
	return chat;
}

let keys = 0;
/** Held for its check, until `release`. */
async function write(who: SeededUser, chat: Chat, text = "Hello there") {
	keys += 1;
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId: chat.conversationId,
		text,
	});
	return itemId;
}

/** As the real check does once its time is up. */
const release = ({ root }: Chat, itemId: Id<"chat_items">) =>
	root.mutation(internal.chat.moderation.check.failOpen, { itemId });

async function say(who: SeededUser, chat: Chat) {
	const itemId = await write(who, chat);
	await release(chat, itemId);
	return itemId;
}

/** What the seeker's phone is sent of a message from the Xolacer. */
async function pushesOf(chat: Chat, phone = "seeker-new") {
	await runPushes(chat.root);
	return await takePushes(chat.root, phone);
}

const stateOf = ({ conversationId, root }: Chat, { profileId }: SeededUser) =>
	root.run((ctx) =>
		ctx.db
			.query("chat_states")
			.withIndex("by_conversation_and_profile", (q) =>
				q.eq("conversationId", conversationId).eq("profileId", profileId)
			)
			.unique()
	);

const setNotifications = ({ t }: SeededUser, change: object) =>
	t.mutation(api.preferences.update, {
		notifications: {
			enabled: true,
			gentleReturn: true,
			milestone: true,
			patternNudge: true,
			...change,
		},
	});

const previews = (
	{ t }: SeededUser,
	notificationChatPreviews: "name_only" | "none"
) => t.mutation(api.preferences.update, { notificationChatPreviews });

const markRead = (
	who: SeededUser,
	{ conversationId }: Chat,
	throughItemId: Id<"chat_items">
) => who.t.mutation(api.chat.reads.markRead, { conversationId, throughItemId });

const badgeOf = async ({ t }: SeededUser) =>
	(await t.query(api.chat.reads.badge, {})).unread;

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const MINUTE = 60_000;
const quiet = (badge: number) => ({ badge, data: { type: "badge" } });

beforeEach(() => {
	vi.useFakeTimers({
		now: Date.UTC(2026, 11, 29, 12),
		toFake: [...PUSH_CLOCK],
	});
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("a message push", () => {
	it("goes out once the message is released, only to builds with Chat v1, and says who wrote but not what", async () => {
		const chat = await openChat();
		const itemId = await write(chat.xolacer, chat, "The secret words");
		expect(await pushesOf(chat)).toEqual([]);

		await release(chat, itemId);
		expect(await pushesOf(chat)).toEqual([
			{
				badge: 1,
				body: "Sent you a message",
				categoryId: "chat_reply",
				channelId: "chat_message",
				collapseId: itemId,
				data: {
					conversationId: chat.conversationId,
					itemId,
					ordinal: 1,
					type: "chat_message",
				},
				mutableContent: true,
				priority: "high",
				sound: "message.wav",
				tag: itemId,
				title: "River",
			},
		]);
		expect(await takePushes(chat.root, "seeker-old")).toEqual([]);
		expect(await takePushes(chat.root, "xolacer-new")).toEqual([]);
	});

	it("never goes out for one that is held or blocked, and leaves nothing behind", async () => {
		const chat = await openChat();
		const before = await stateOf(chat, chat.seeker);
		await write(chat.xolacer, chat);
		const blocked = await write(chat.xolacer, chat);
		await chat.root.run((ctx) => blockMessage(ctx, blocked, "threat"));
		// By the check itself too: it holds a phone number.
		await release(
			chat,
			await write(chat.xolacer, chat, "Call +44 7700 900123")
		);

		await chat.root.mutation(internal.chat.push.message, { itemId: blocked });

		expect(await pushesOf(chat)).toEqual([]);
		expect(await stateOf(chat, chat.seeker)).toEqual(before);
	});

	const MEANWHILE: Record<
		string,
		(chat: Chat, itemId: Id<"chat_items">) => Promise<unknown>
	> = {
		"another person signed in on that phone": async ({ root }) =>
			phoneOf(await asNewUser(3, root), "seeker-new", "2.0.0"),
		"chat was switched off": async () => vi.stubEnv("CHAT_V1_LIVE", "false"),
		"it was deleted": (chat, itemId) =>
			chat.xolacer.t.mutation(api.chat.messages.remove, {
				conversationId: chat.conversationId,
				itemId,
			}),
		"the chat ended": ({ conversationId, xolacer }) =>
			xolacer.t.mutation(api.xolacers.lifecycle.end, { conversationId }),
		"the chat was locked": ({ conversationId, root }) =>
			root.run((ctx) => lock(ctx, conversationId, { at: Date.now() })),
		"their account was deleted": ({ root, seeker }) =>
			root.run((ctx) =>
				ctx.db.patch("users", seeker.userId, { accountStatus: "deleted" })
			),
		"their account was suspended": ({ root, seeker }) =>
			root.run((ctx) =>
				ctx.db.patch("users", seeker.userId, { accountStatus: "suspended" })
			),
		"they blocked the other one": ({ conversationId, seeker }) =>
			seeker.t.mutation(api.xolacers.lifecycle.block, { conversationId }),
		"they read it": (chat, itemId) => markRead(chat.seeker, chat, itemId),
		"they turned all notifications off": ({ seeker }) =>
			setNotifications(seeker, { enabled: false }),
		"they turned chat notifications off": ({ seeker }) =>
			setNotifications(seeker, { chat: false }),
		"they were banned": ({ seeker }) => stopped(seeker),
		"we don't know yet who their new account is": ({ root, seeker }) =>
			root.run((ctx) =>
				ctx.db.insert("moderation_sign_in_checks", {
					askedAt: Date.now(),
					profileId: seeker.profileId,
					waitsUntil: Date.now() + MINUTE,
				})
			),
		"Xolace took it down": ({ root }, itemId) =>
			root.run(async (ctx) => {
				const item = await messageById(ctx, itemId);
				return item && (await hideMessage(ctx, item, { now: Date.now() }));
			}),
	};
	it.each(Object.entries(MEANWHILE))(
		"doesn't go out when, before it is sent, %s",
		async (_, happens) => {
			const chat = await openChat();
			const itemId = await say(chat.xolacer, chat);
			await happens(chat, itemId);
			const pushes = await pushesOf(chat);
			expect(pushes.filter(({ title }) => title)).toEqual([]);
			expect((await stateOf(chat, chat.seeker))?.lastPushedAt).toBeUndefined();
		}
	);

	it("goes out once for a message that is edited, before it is sent and after", async () => {
		const chat = await openChat();
		const itemId = await say(chat.xolacer, chat);
		const edit = async (text: string) => {
			const { conversationId } = chat;
			await chat.xolacer.t.mutation(api.chat.messages.edit, {
				conversationId,
				itemId,
				text,
			});
			const editId = await chat.root.run(
				async (ctx) =>
					(await ctx.db.query("chat_edits").order("desc").first())?._id
			);
			await chat.root.mutation(internal.chat.moderation.check.failOpen, {
				editId,
				itemId,
			});
		};
		await edit("Other words");
		expect(await pushesOf(chat)).toHaveLength(1);
		later(3 * MINUTE);
		await edit("And others");
		expect(await pushesOf(chat)).toEqual([]);
	});

	it("starts no two minutes when it reached no phone", async () => {
		const chat = await openChat();
		await chat.root.run(async (ctx) => {
			for (const { _id } of await ctx.db.query("push_devices").collect()) {
				await pushNotifications.pauseNotificationsForUser(ctx, {
					userId: _id,
				});
			}
		});
		await say(chat.xolacer, chat);
		await runPushes(chat.root);
		expect((await stateOf(chat, chat.seeker))?.lastPushedAt).toBeUndefined();
	});

	describe("to an Android phone", () => {
		const SHOWS = { canShowMessages: true, platform: "android" } as const;

		it("holds nothing but ids where the build shows messages itself", async () => {
			const chat = await openChat();
			await phoneOf(chat.seeker, "seeker-new", "2.0.0", SHOWS);
			const itemId = await say(chat.xolacer, chat);
			// Any other field could make Google show it, and then no code of ours runs.
			expect(await pushesOf(chat)).toEqual([
				{
					data: {
						conversationId: chat.conversationId,
						itemId,
						ordinal: expect.any(Number),
						type: "chat_message",
					},
					priority: "high",
				},
			]);
		});

		it("says who wrote where the build doesn't, also once an older one runs there again", async () => {
			const chat = await openChat();
			const older = { platform: "android" } as const;
			await phoneOf(chat.seeker, "seeker-new", "2.0.0", older);
			await say(chat.xolacer, chat);
			const said = [{ body: "Sent you a message", title: "River" }];
			expect(await pushesOf(chat)).toMatchObject(said);

			await phoneOf(chat.seeker, "seeker-new", "2.0.0", SHOWS);
			await phoneOf(chat.seeker, "seeker-new", "2.0.0", older);
			later(3 * MINUTE);
			await say(chat.xolacer, chat);
			expect(await pushesOf(chat)).toMatchObject(said);
		});

		it("never to an iPhone, whatever that says of itself", async () => {
			const chat = await openChat();
			const iphone = { ...SHOWS, platform: "ios" } as const;
			await phoneOf(chat.seeker, "seeker-new", "2.0.0", iphone);
			await say(chat.xolacer, chat);
			expect(await pushesOf(chat)).toMatchObject([
				{ body: "Sent you a message", title: "River" },
			]);
		});

		it("goes to each of their phones as that one can show it", async () => {
			const chat = await openChat();
			await phoneOf(chat.seeker, "seeker-old", "2.0.0", SHOWS);
			await say(chat.xolacer, chat);
			expect(await pushesOf(chat)).toMatchObject([{ title: "River" }]);
			const [push] = await takePushes(chat.root, "seeker-old");
			expect(Object.keys(push ?? {}).sort()).toEqual(["data", "priority"]);
		});

		it("is only the number while the chat is muted or one sounded a moment ago", async () => {
			const chat = await openChat();
			await phoneOf(chat.seeker, "seeker-new", "2.0.0", SHOWS);
			await say(chat.xolacer, chat);
			await pushesOf(chat);
			await say(chat.xolacer, chat);
			expect(await pushesOf(chat)).toEqual([quiet(2)]);
			later(3 * MINUTE);
			await chat.seeker.t.mutation(api.chat.states.mute, {
				conversationId: chat.conversationId,
				duration: "always",
			});
			await say(chat.xolacer, chat);
			expect(await pushesOf(chat)).toEqual([quiet(3)]);
		});
	});

	it("offers Reply only to someone who can write there as it is sent", async () => {
		const chat = await openChat();
		await say(chat.xolacer, chat);
		await stopped(chat.seeker, "restrict");
		expect(await pushesOf(chat)).toMatchObject([
			{ categoryId: "chat_message", title: "River" },
		]);
	});

	it("changes only the number for another in the same chat within two minutes, also when nothing comes after", async () => {
		const chat = await openChat();
		await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toHaveLength(1);
		later(2 * MINUTE - 1);
		await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toEqual([quiet(2)]);
		later(1);
		expect(await pushesOf(chat)).toEqual([]);
		// The window began with the one they heard, and not with this.
		await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toMatchObject([{ badge: 3, title: "River" }]);
		// The other way there is a window of its own.
		await say(chat.seeker, chat);
		expect(await pushesOf(chat, "xolacer-new")).toMatchObject([
			{ badge: 1, title: "Camper AB12" },
		]);
	});

	describe("within two minutes of one that sounded", () => {
		const SOON = 30_000;
		const next = async (chat: Chat) => {
			later(SOON);
			await say(chat.xolacer, chat);
			return await pushesOf(chat);
		};

		it("sounds again once they have read the chat, and what they read isn't sent again", async () => {
			const chat = await openChat();
			const itemId = await say(chat.xolacer, chat);
			expect(await pushesOf(chat)).toHaveLength(1);
			await markRead(chat.seeker, chat, itemId);
			expect(await pushesOf(chat)).toEqual([]);
			expect(await next(chat)).toMatchObject([{ badge: 1, title: "River" }]);
			// That one they haven't read.
			expect(await next(chat)).toEqual([quiet(2)]);
		});

		it("sounds for one that was released as they read the one before", async () => {
			const chat = await openChat();
			const itemId = await say(chat.xolacer, chat);
			await pushesOf(chat);
			await say(chat.xolacer, chat);
			await markRead(chat.seeker, chat, itemId);
			expect(await pushesOf(chat)).toMatchObject([
				{ badge: 1, title: "River" },
			]);
		});

		it("doesn't sound again for someone who reads on one of two phones", async () => {
			const chat = await openChat();
			await phoneOf(chat.seeker, "seeker-old", "2.0.0");
			const itemId = await say(chat.xolacer, chat);
			await pushesOf(chat);
			await markRead(chat.seeker, chat, itemId);
			expect(await pushesOf(chat)).toEqual([quiet(0)]);
			expect(await next(chat)).toEqual([quiet(1)]);
		});

		it("doesn't sound again for a read that takes them no further, or not as far as that one", async () => {
			const chat = await openChat();
			const [first, second] = [
				await say(chat.xolacer, chat),
				await say(chat.xolacer, chat),
			];
			await markRead(chat.seeker, chat, first);
			await pushesOf(chat);
			later(3 * MINUTE);
			await say(chat.xolacer, chat);
			expect((await pushesOf(chat)).at(-1)).toMatchObject({ title: "River" });
			// The phone tells of these late: neither is the one that sounded.
			await markRead(chat.seeker, chat, first);
			expect(await next(chat)).toEqual([quiet(3)]);
			await markRead(chat.seeker, chat, second);
			expect(await next(chat)).toEqual([quiet(3)]);
		});

		it("costs a read nothing once the two minutes are over", async () => {
			const chat = await openChat();
			const itemId = await say(chat.xolacer, chat);
			await pushesOf(chat);
			const pushed = (await stateOf(chat, chat.seeker))?.lastPushedAt;
			expect(pushed).toBeDefined();
			later(2 * MINUTE);
			await markRead(chat.seeker, chat, itemId);
			expect((await stateOf(chat, chat.seeker))?.lastPushedAt).toBe(pushed);
		});
	});

	it("changes only the number while the chat is muted, until the mute runs out", async () => {
		const chat = await openChat();
		await chat.seeker.t.mutation(api.chat.states.mute, {
			conversationId: chat.conversationId,
			duration: "hour",
		});
		await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toEqual([quiet(1)]);
		later(60 * MINUTE);
		await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toMatchObject([{ badge: 2, title: "River" }]);

		later(3 * MINUTE);
		await chat.seeker.t.mutation(api.chat.states.mute, {
			conversationId: chat.conversationId,
			duration: "always",
		});
		await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toEqual([quiet(3)]);
	});

	it("names nobody for someone who chose no name or message", async () => {
		const chat = await openChat();
		await previews(chat.seeker, "name_only");
		await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toMatchObject([
			{ body: "Sent you a message", title: "River" },
		]);
		later(3 * MINUTE);
		await previews(chat.seeker, "none");
		// An older build of theirs saves its switches, without this one or with all it once got.
		await setNotifications(chat.seeker, {});
		await setNotifications(chat.seeker, { chatPreviews: "name_and_message" });
		await say(chat.xolacer, chat);
		const pushes = await pushesOf(chat);
		expect(pushes).toMatchObject([
			{ body: "You have a new message", title: "Xolace" },
		]);
		expect(JSON.stringify(pushes)).not.toContain("River");
	});

	it("goes to a phone by the build that last ran on it", async () => {
		const chat = await openChat();
		await phoneOf(chat.seeker, "seeker-new");
		await phoneOf(chat.seeker, "seeker-old", "2.0.0");
		await say(chat.xolacer, chat);
		await runPushes(chat.root);
		expect(await takePushes(chat.root, "seeker-new")).toEqual([]);
		expect(await takePushes(chat.root, "seeker-old")).toHaveLength(1);
	});
});

describe("the number on the icon", () => {
	/** The seeker reads on one of these two phones. */
	async function withTwoPhones() {
		const chat = await openChat();
		await phoneOf(chat.seeker, "seeker-old", "2.0.0");
		return chat;
	}

	it("is in every push the one the app itself shows", async () => {
		const chat = await openChat();
		for (const _ of [1, 2, 3]) {
			await say(chat.xolacer, chat);
			later(3 * MINUTE);
		}
		const badge = await badgeOf(chat.seeker);
		expect(badge).toBe(3);
		expect((await pushesOf(chat)).map((push) => push.badge)).toEqual([3, 3, 3]);
	});

	it("goes to their phones once they stop reading, once, however often the position moved", async () => {
		const chat = await withTwoPhones();
		const items: Id<"chat_items">[] = [];
		for (let n = 0; n < 6; n += 1) {
			items.push(await say(chat.xolacer, chat));
		}
		await pushesOf(chat);
		await takePushes(chat.root, "seeker-old");
		for (const itemId of items.slice(0, 5)) {
			await markRead(chat.seeker, chat, itemId);
			later(1000);
		}
		expect(await runPushes(chat.root)).toBe(1);
		for (const phone of ["seeker-new", "seeker-old"]) {
			expect(await takePushes(chat.root, phone)).toEqual([quiet(1)]);
		}

		// It came and was read before the next: the number is what they have.
		later(MINUTE);
		await markRead(chat.seeker, chat, items[5] as Id<"chat_items">);
		await say(chat.xolacer, chat);
		await runPushes(chat.root);
		const again = await takePushes(chat.root, "seeker-new");
		expect(again.map(({ badge }) => badge)).toEqual([1]);
	});

	it("goes to their phones each time they read, not only the first", async () => {
		const chat = await withTwoPhones();
		for (const _ of [1, 2]) {
			const itemId = await say(chat.xolacer, chat);
			await pushesOf(chat);
			await takePushes(chat.root, "seeker-old");
			await markRead(chat.seeker, chat, itemId);
			await runPushes(chat.root);
			for (const phone of ["seeker-new", "seeker-old"]) {
				expect(await takePushes(chat.root, phone)).toEqual([quiet(0)]);
			}
			later(MINUTE);
		}
	});

	it("isn't sent when the last push already gave it", async () => {
		const chat = await withTwoPhones();
		const itemId = await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toHaveLength(1);
		await markRead(chat.seeker, chat, itemId);
		await say(chat.xolacer, chat);
		expect(await pushesOf(chat)).toEqual([quiet(1)]);
	});

	it("isn't sent for a read that takes them no further, nor to someone with one phone", async () => {
		const chat = await withTwoPhones();
		const itemId = await say(chat.xolacer, chat);
		await runPushes(chat.root);
		await markRead(chat.seeker, chat, itemId);
		await runPushes(chat.root);
		later(MINUTE);
		await markRead(chat.seeker, chat, itemId);
		expect(await runPushes(chat.root)).toBe(0);

		await phoneOf(chat.seeker, "seeker-old");
		await markRead(chat.seeker, chat, await say(chat.xolacer, chat));
		await runPushes(chat.root);
		later(MINUTE);
		expect(await runPushes(chat.root)).toBe(0);
	});
});
