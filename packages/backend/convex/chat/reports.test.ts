// @vitest-environment edge-runtime
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { deleteAccounts } from "../test/deletion.helpers";
import {
	allScheduledCalls,
	becomeXolacer,
	expectCode,
	manyOf,
	openChat,
	pairWithLimits,
} from "../test/fixtures.helpers";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { blockMessage, releaseMessage } from "./core/delivery";
import { releaseEdit } from "./core/edits";
import { givePrivateCard } from "./core/timeline";

const h = vi.hoisted(() => ({
	capture: vi.fn(),
	emails: [] as { text: string }[],
	holds: false,
}));
vi.mock("../outreach/email/resend", async (orig) => ({
	...(await orig<typeof import("../outreach/email/resend")>()),
	resendClient: () => ({
		sendEmail: (_ctx: unknown, email: (typeof h.emails)[number]) => {
			h.emails.push(email);
			return Promise.resolve("email");
		},
	}),
}));
// Let through as it is sent, unless a test holds it.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: async (
		ctx: Parameters<typeof releaseMessage>[0],
		{ editId, itemId }: { editId?: Id<"chat_edits">; itemId: Id<"chat_items"> }
	) => {
		if (!h.holds) {
			await (editId
				? releaseEdit(ctx, editId, Date.now())
				: releaseMessage(ctx, itemId, Date.now()));
		}
	},
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../posthog", () => ({ posthog: { capture: h.capture } }));
vi.mock("../revenuecat", () => revenuecatMock());

/** Reports made in a chat, and what is kept of it for staff (`docs/plan/chat-v1.md` §5.4). */

const NOW = Date.UTC(2026, 11, 28, 12);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const { reportItem, reportPerson } = api.chat.reports;

type Chat = Awaited<ReturnType<typeof openChat>>;
type Reported = Partial<{
	alsoBlock: boolean;
	clientId: string;
	otherText: string;
	reason: (typeof reportItem)["_args"]["reason"];
}>;

beforeEach(() => {
	h.capture.mockReset().mockResolvedValue(undefined);
	h.emails.length = 0;
	h.holds = false;
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	vi.stubEnv("ESCALATION_ALERT_TO", "safety@example.com");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

async function opened(pair?: Parameters<typeof openChat>[0]) {
	const chat = await openChat(pair);
	if (!pair) {
		registerRateLimiter(chat.root);
	}
	return chat;
}

let keys = 0;
const key = () => {
	keys += 1;
	return `key-${keys}`;
};

/** Sends it a second after the last, and gives its id. */
async function say({ t }: SeededUser, { conversationId }: Chat, text: string) {
	later(1000);
	const { itemId } = await t.mutation(api.chat.messages.send, {
		clientId: key(),
		conversationId,
		text,
	});
	return itemId;
}

const asSent = (more: Reported) => ({
	alsoBlock: false,
	clientId: key(),
	reason: "harassment" as const,
	...more,
});
const reportsItem = (
	{ t }: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">,
	itemId: Id<"chat_items">,
	more: Reported = {}
) => t.action(reportItem, { conversationId, itemId, ...asSent(more) });
const reportsPerson = (
	{ t }: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">,
	more: Reported = {}
) => t.action(reportPerson, { conversationId, ...asSent(more) });

const reportsIn = ({ root }: Pick<Chat, "root">) =>
	root.run((ctx) => ctx.db.query("moderation_reports").collect());
const snapshotsIn = ({ root }: Pick<Chat, "root">) =>
	root.run((ctx) => ctx.db.query("moderation_snapshots").collect());
async function onlySnapshot(chat: Pick<Chat, "root">) {
	const [snapshot, ...others] = await snapshotsIn(chat);
	expect(others).toEqual([]);
	if (!snapshot) {
		throw new Error("Nothing was kept");
	}
	return snapshot;
}
const textsOf = async (chat: Pick<Chat, "root">) =>
	(await onlySnapshot(chat)).items.map(({ text }) => text);

describe("the evidence snapshot", () => {
	it("keeps the message, the 10 before it and the 5 after, as both could see them", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const ids: Id<"chat_items">[] = [];
		for (let n = 1; n <= 20; n += 1) {
			ids.push(await say(n % 2 ? seeker : xolacer, chat, `m${n}`));
		}
		await reportsItem(seeker, chat, ids[11] as Id<"chat_items">);

		expect(await textsOf(chat)).toEqual(
			Array.from({ length: 16 }, (_, at) => `m${at + 2}`)
		);
		const { frozenAt, items } = await onlySnapshot(chat);
		expect(frozenAt).toBe(Date.now());
		expect(items[10]).toMatchObject({
			by: { name: "River", role: "xolacer" },
			isReported: true,
			isSubject: true,
			text: "m12",
		});
		expect(items[9]).toMatchObject({
			by: { role: "seeker" },
			isSubject: false,
			text: "m11",
		});
		expect(items.filter(({ isReported }) => isReported)).toHaveLength(1);
		const [report] = await root.run((ctx) =>
			ctx.db.query("moderation_reports").collect()
		);
		expect(report).toMatchObject({
			conversationId: chat.conversationId,
			itemId: ids[11],
			priority: "xolacer",
			reason: "harassment",
			reporterProfileId: seeker.profileId,
			source: "member",
			status: "open",
			subjectProfileId: xolacer.profileId,
		});
	});

	it("holds nothing that only one of the two could see", async () => {
		const chat = await opened();
		const { conversationId, root, seeker, xolacer } = chat;
		const first = await say(xolacer, chat, "Shared");
		// A line of the chat's own isn't a message either.
		await xolacer.t.mutation(api.xolacers.lifecycle.rest, { conversationId });
		await seeker.t.mutation(api.age.declarations.declare, {
			dateOfBirth: "1990-05-01",
			platform: "ios",
			promptVersion: "xolacer_chat.v1",
			surface: "xolacer_chat",
		});
		await seeker.t.mutation(api.xolacers.lifecycle.pickBackUp, {
			conversationId,
		});
		h.holds = true;
		const blocked = await say(seeker, chat, "My blocked words");
		await root.run((ctx) => blockMessage(ctx, blocked, "threat"));
		await say(seeker, chat, "My held words");
		await say(xolacer, chat, "Their held words");
		await root.run(async (ctx) => {
			const beside = await ctx.db.get("chat_items", first);
			if (beside) {
				await givePrivateCard(ctx, {
					beside,
					card: { kind: "safety_tips" },
					fallbackText: "A private card",
					now: Date.now(),
					to: seeker.profileId,
				});
			}
		});
		// An edit that never went out, of the very message reported.
		await xolacer.t.mutation(api.chat.messages.edit, {
			conversationId,
			itemId: first,
			text: "Their held edit",
		});
		await reportsItem(seeker, chat, first);

		expect((await onlySnapshot(chat)).items).toEqual([
			expect.objectContaining({ revisions: [], text: "Shared" }),
		]);
	});

	it("keeps the earlier words of every message in it, the newest first", async () => {
		const chat = await opened();
		const { seeker, xolacer } = chat;
		const near = await say(seeker, chat, "Near, as sent");
		const said = await say(xolacer, chat, "As sent");
		for (const [who, itemId, text] of [
			[xolacer, said, "Edited once"],
			[xolacer, said, "Edited twice"],
			[seeker, near, "Near, edited"],
		] as const) {
			later(1000);
			await who.t.mutation(api.chat.messages.edit, {
				conversationId: chat.conversationId,
				itemId,
				text,
			});
		}
		await reportsItem(seeker, chat, said);

		const { items } = await onlySnapshot(chat);
		expect(
			items.map(({ revisions, text }) => [text, revisions.map((r) => r.text)])
		).toEqual([
			["Near, edited", ["Near, as sent"]],
			["Edited twice", ["Edited once", "As sent"]],
		]);
	});

	it("takes a deleted message's words from what is held, for 30 days", async () => {
		const chat = await opened();
		const { seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Taken back");
		await xolacer.t.mutation(api.chat.messages.remove, {
			conversationId: chat.conversationId,
			itemId: said,
		});
		const deletedAt = Date.now();
		vi.setSystemTime(deletedAt + 30 * DAY - 1);
		await reportsItem(seeker, chat, said);
		expect((await onlySnapshot(chat)).items).toEqual([
			expect.objectContaining({ deletedAt, revisions: [], text: "Taken back" }),
		]);

		vi.setSystemTime(deletedAt + 30 * DAY);
		await expectCode(
			() => reportsItem(seeker, chat, said, { reason: "sexual_content" }),
			"not_reportable"
		);
		expect(await reportsIn(chat)).toHaveLength(1);
	});

	it("for a person, goes around the latest message, and is empty in a chat with none", async () => {
		const chat = await opened();
		await reportsPerson(chat.seeker, chat);
		expect((await onlySnapshot(chat)).items).toEqual([]);
		for (let n = 1; n <= 12; n += 1) {
			await say(chat.xolacer, chat, `m${n}`);
		}
		await reportsPerson(chat.seeker, chat);
		const [, second] = await snapshotsIn(chat);
		expect(second?.items.map(({ text }) => text)).toEqual(
			Array.from({ length: 11 }, (_, at) => `m${at + 2}`)
		);
		// It is a person who was reported, not that message.
		expect(second?.items.some(({ isReported }) => isReported)).toBe(false);
	});

	it("passes over the chat's own lines, however many follow the message", async () => {
		const chat = await opened();
		const { conversationId, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Said");
		await xolacer.t.mutation(api.xolacers.lifecycle.rest, { conversationId });
		await reportsPerson(seeker, chat);
		expect(await reportsIn(chat)).toMatchObject([{ latestItemId: said }]);
		expect((await onlySnapshot(chat)).items).toMatchObject([{ text: "Said" }]);
	});

	it("saves however long the messages and however many their versions, and says what it left out", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		// 25 bytes each: the longest message there can be.
		const longest = "👨‍👩‍👧‍👦".repeat(4000);
		const ids: Id<"chat_items">[] = [];
		for (let n = 0; n < 16; n += 1) {
			later(MINUTE);
			ids.push(await say(n % 2 ? xolacer : seeker, chat, longest));
		}
		const reported = ids[9] as Id<"chat_items">;
		await root.run(async (ctx) => {
			for (const itemId of [reported, ids[8] as Id<"chat_items">]) {
				for (let n = 0; n < 60; n += 1) {
					await ctx.db.insert("chat_removed_text", {
						authorProfileId: xolacer.profileId,
						conversationId: chat.conversationId,
						itemId,
						parts: [{ text: `v${n} ${longest}`, type: "text" }],
						purgeAfter: Date.now() + DAY,
						reason: "edited",
						removedAt: n,
					});
				}
			}
		});
		await reportsItem(seeker, chat, reported);

		const snapshot = await onlySnapshot(chat);
		expect(snapshot.items).toHaveLength(15);
		const kept = snapshot.items.find(({ isReported }) => isReported);
		expect(kept?.text).toBe(longest);
		expect(kept?.revisions[0]?.text.startsWith("v59 ")).toBe(true);
		expect(kept?.isMissingRevisions).toBe(true);
		const near = snapshot.items.at(8);
		expect(near?.isCut).toBe(true);
		expect(longest.startsWith(near?.text ?? "x")).toBe(true);
		expect(
			new TextEncoder().encode(JSON.stringify(snapshot)).length
		).toBeLessThan(1_000_000);
	});

	it("never changes again, whatever becomes of the chat and of both accounts", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "What I said");
		await reportsItem(seeker, chat, said);
		const before = await onlySnapshot(chat);
		const onIt = { conversationId: chat.conversationId, itemId: said };

		await xolacer.t.mutation(api.chat.messages.edit, { ...onIt, text: "Nice" });
		await xolacer.t.mutation(api.chat.messages.remove, onIt);
		await seeker.t.mutation(api.xolacers.lifecycle.block, {
			conversationId: chat.conversationId,
		});
		for (const who of [xolacer, seeker]) {
			await deleteAccounts(who);
		}
		expect(
			await root.run((ctx) => ctx.db.query("chat_items").collect())
		).toEqual([]);
		expect(await onlySnapshot(chat)).toEqual(before);
		expect(await reportsIn(chat)).toEqual([
			expect.not.objectContaining({ reporterProfileId: seeker.profileId }),
		]);
	});
});

describe("who can report", () => {
	it("is either of the two, about the other's message alone", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const stranger = await asNewUser(9, root);
		const mine = await say(seeker, chat, "Mine");
		const theirs = await say(xolacer, chat, "Theirs");
		const line = await root.run(async (ctx) => {
			const item = await ctx.db.get("chat_items", theirs);
			if (!item) {
				throw new Error("No message");
			}
			await givePrivateCard(ctx, {
				beside: item,
				card: { kind: "safety_tips" },
				fallbackText: "A private card",
				now: Date.now(),
				to: seeker.profileId,
			});
			const all = await ctx.db.query("chat_items").collect();
			return all.filter(({ type }) => type !== "message");
		});
		h.holds = true;
		const held = await say(xolacer, chat, "Held");

		expect(line.length).toBeGreaterThan(0);
		for (const itemId of [mine, held, ...line.map(({ _id }) => _id)]) {
			await expectCode(
				() => reportsItem(seeker, chat, itemId),
				"message_unavailable"
			);
		}
		await expectCode(
			() => reportsItem(stranger, chat, theirs),
			"chat_not_found"
		);
		await expectCode(() => reportsPerson(stranger, chat), "chat_not_found");
		expect(await reportsIn(chat)).toEqual([]);

		await reportsItem(xolacer, chat, mine);
		expect(await reportsIn(chat)).toEqual([
			expect.objectContaining({
				priority: "normal",
				subjectProfileId: seeker.profileId,
			}),
		]);
	});

	it("is not for a message of another chat, or an announcement", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const other = await opened({
			seeker: await asNewUser(5, root),
			xolacer,
		});
		const elsewhere = await say(xolacer, other, "To someone else");
		await expectCode(
			() => reportsItem(seeker, chat, elsewhere),
			"message_unavailable"
		);
		await asAdmin(9, root).mutation(api.admin.announcements.publish, {
			clientId: key(),
			text: "News",
		});
		const [news] = await root.run((ctx) =>
			ctx.db.query("chat_conversations").order("desc").take(1)
		);
		const [told] = await root.run((ctx) =>
			ctx.db.query("chat_items").order("desc").take(1)
		);
		if (!(news && told) || news.kind !== "announcements") {
			throw new Error("No announcement");
		}
		const inNews = { conversationId: news._id };
		await expectCode(
			() => reportsItem(seeker, inNews, told._id),
			"chat_not_found"
		);
		await expectCode(
			() => reportsItem(seeker, chat, told._id),
			"message_unavailable"
		);
		await expectCode(() => reportsPerson(seeker, inNews), "chat_not_found");
		expect(await reportsIn(chat)).toEqual([]);
	});

	it("is not for what was said before they joined", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Before");
		await root.run(async (ctx) => {
			for (const { _id } of await ctx.db.query("chat_members").collect()) {
				await ctx.db.patch("chat_members", _id, { joinedAtSeq: 1000 });
			}
		});
		await expectCode(
			() => reportsItem(seeker, chat, said),
			"message_unavailable"
		);
	});

	it("is anyone who can read the chat, resting, ended or restricted, and the Xolacer a block took it from", async () => {
		const chat = await opened();
		const { conversationId, root, seeker, xolacer } = chat;
		const theirs = await say(xolacer, chat, "Theirs");
		const mine = await say(seeker, chat, "Mine");
		const { block, end, rest } = api.xolacers.lifecycle;

		await xolacer.t.mutation(rest, { conversationId });
		await reportsItem(seeker, chat, theirs);
		await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: Date.now(),
				kind: "restrict",
				profileId: seeker.profileId,
				until: Date.now() + DAY,
			})
		);
		await reportsItem(seeker, chat, theirs, { reason: "money" });
		await xolacer.t.mutation(end, { conversationId });
		await reportsItem(seeker, chat, theirs, { reason: "sexual_content" });
		expect(await reportsIn(chat)).toHaveLength(3);

		await seeker.t.mutation(block, { conversationId });
		await reportsItem(seeker, chat, theirs, { reason: "contact_details" });
		expect(await reportsIn(chat)).toHaveLength(4);
		await reportsItem(xolacer, chat, mine);
		expect(await reportsIn(chat)).toHaveLength(5);
	});

	it("keeps what a Xolacer read of someone who then blocked them, and of nobody a chat was taken from otherwise", async () => {
		const chat = await opened();
		const { conversationId, root, seeker, xolacer } = chat;
		await say(xolacer, chat, "Hello");
		const cruel = await say(seeker, chat, "Something cruel");
		const takeFrom = (profileId: Id<"emotional_profiles">) =>
			root.run(async (ctx) => {
				const members = await ctx.db.query("chat_members").collect();
				const member = members.find((one) => one.profileId === profileId);
				if (member) {
					await ctx.db.patch("chat_members", member._id, { access: "none" });
				}
			});
		await takeFrom(xolacer.profileId);
		await expectCode(() => reportsPerson(xolacer, chat), "chat_not_found");

		await seeker.t.mutation(api.xolacers.lifecycle.block, { conversationId });
		expect(
			await xolacer.t.query(api.chat.reads.thread, { conversationId })
		).toBeNull();
		expect(await reportsPerson(xolacer, chat)).toEqual({ blocked: false });
		expect(await textsOf(chat)).toEqual(["Hello", "Something cruel"]);
		await reportsItem(xolacer, chat, cruel);
		expect(await snapshotsIn(chat)).toHaveLength(2);

		// Only the block opens it: nobody blocked the seeker.
		await takeFrom(seeker.profileId);
		await expectCode(() => reportsPerson(seeker, chat), "chat_not_found");
	});

	it("can say a Xolacer acted outside their role, but only of a Xolacer", async () => {
		const chat = await opened();
		const reason = "outside_role";
		await expect(reportsPerson(chat.xolacer, chat, { reason })).rejects.toThrow(
			"role"
		);
		await reportsPerson(chat.seeker, chat, { reason });
		expect(await reportsIn(chat)).toHaveLength(1);
	});

	it("says what happened under something else, up to 1,000 characters, and nowhere else", async () => {
		const chat = await opened();
		const { seeker } = chat;
		const reason = "something_else";
		await expectCode(() => reportsPerson(seeker, chat, { reason }), "empty");
		await expectCode(
			() => reportsPerson(seeker, chat, { otherText: " \n", reason }),
			"empty"
		);
		await expectCode(
			() =>
				reportsPerson(seeker, chat, { otherText: "a".repeat(1001), reason }),
			"too_long"
		);
		await reportsPerson(seeker, chat, { otherText: "🙂".repeat(1000), reason });
		await reportsPerson(seeker, chat, { otherText: "Typed, then unpicked" });
		expect(
			(await reportsIn(chat)).map(({ otherText, reason: why }) => [
				why,
				otherText?.length,
			])
		).toEqual([
			["something_else", 2000],
			["harassment", undefined],
		]);
	});
});

describe("how often", () => {
	it("makes one report of a double tap, or of a retry after a lost answer", async () => {
		const chat = await opened();
		const { conversationId, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Said");
		const clientId = key();
		await Promise.all([
			reportsItem(seeker, chat, said, { clientId }),
			reportsItem(seeker, chat, said, { clientId }),
		]);
		// Whatever has become of the chat since.
		await seeker.t.mutation(api.xolacers.lifecycle.block, { conversationId });
		await chat.root.run(async (ctx) => {
			const report = await ctx.db.query("moderation_reports").first();
			if (report) {
				await ctx.db.patch("moderation_reports", report._id, {
					status: "dismissed",
				});
			}
		});
		await reportsItem(seeker, chat, said, { clientId });
		expect(await reportsIn(chat)).toHaveLength(1);
		expect(await snapshotsIn(chat)).toHaveLength(1);
		expect(h.capture.mock.calls.filter(isReportEvent)).toHaveLength(1);
	});

	it("blocks on a retry that asks for it, and takes another reason for another report", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Said");
		const clientId = key();
		await reportsItem(seeker, chat, said, { clientId });
		await reportsItem(seeker, chat, said, {
			clientId,
			reason: "safety_concern",
		});
		expect((await reportsIn(chat)).map(({ reason }) => reason)).toEqual([
			"harassment",
			"safety_concern",
		]);
		expect(
			await root.run((ctx) => ctx.db.query("escalation_events").collect())
		).toHaveLength(1);
		expect(await isBlocked(chat)).toBe(false);
		await reportsItem(seeker, chat, said, { alsoBlock: true, clientId });
		expect(await isBlocked(chat)).toBe(true);
		expect(await reportsIn(chat)).toHaveLength(2);
		const other = { clientId: key(), reason: "something_else" as const };
		for (const otherText of ["One thing", "One thing", "Another"]) {
			await reportsItem(seeker, chat, said, { ...other, otherText });
		}
		expect(await reportsIn(chat)).toHaveLength(4);
	});

	it("makes no second report of the same thing while the first is open, but blocks if asked", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Said");
		await reportsItem(seeker, chat, said);
		await reportsItem(seeker, chat, said);
		expect(await reportsIn(chat)).toHaveLength(1);
		await reportsItem(seeker, chat, said, { reason: "money" });
		await reportsPerson(seeker, chat);
		await reportsPerson(seeker, chat);
		expect(await reportsIn(chat)).toHaveLength(3);
		await say(xolacer, chat, "And more");
		await reportsPerson(seeker, chat);
		expect(await reportsIn(chat)).toHaveLength(4);

		const [first] = await reportsIn(chat);
		await root.run(async (ctx) => {
			if (first) {
				await ctx.db.patch("moderation_reports", first._id, {
					status: "dismissed",
				});
			}
		});
		await reportsItem(seeker, chat, said);
		await reportsItem(seeker, chat, said, { alsoBlock: true });
		expect(await reportsIn(chat)).toHaveLength(5);
		expect(await isBlocked(chat)).toBe(true);
	});

	it("takes other words, or another person, for another report", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const other = await opened({ seeker, xolacer: await newXolacer(root, 7) });
		// Neither chat has a message yet.
		await reportsPerson(seeker, chat);
		await reportsPerson(seeker, other);
		expect(await reportsIn(chat)).toHaveLength(2);
		const said = await say(xolacer, chat, "Said");
		for (const otherText of ["One thing", "One thing", "Another"]) {
			await reportsItem(seeker, chat, said, {
				otherText,
				reason: "something_else",
			});
		}
		expect(await reportsIn(chat)).toHaveLength(4);
	});

	it("goes on however many reports there are of them, by one person or the check", async () => {
		const chat = await opened(await pairWithLimits());
		registerRateLimiter(chat.root);
		const { conversationId, root, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Said");
		await manyOf(
			root,
			"moderation_reports",
			(n) =>
				({
					clientId: `old-${n}`,
					conversationId,
					countedFrom: seeker.profileId,
					createdAt: Date.now(),
					itemId: said,
					otherText: `Other words ${n}`,
					priority: "xolacer",
					raisedAt: n === 0 ? Date.now() - 2 * DAY : undefined,
					reason: "something_else",
					reporterProfileId: seeker.profileId,
					source: "member",
					status: "open",
					subjectProfileId: xolacer.profileId,
				}) as const
		);
		await reportsItem(seeker, chat, said, { alsoBlock: true });
		await reportsItem(seeker, chat, said, { reason: "safety_concern" });
		await reportsItem(seeker, chat, said, {
			otherText: "New words",
			reason: "something_else",
		});
		expect(await isBlocked(chat)).toBe(true);
		expect(
			await root.run((ctx) => ctx.db.query("escalation_events").collect())
		).toHaveLength(1);
	});

	it("stops at 10 in an hour, but never someone worried about the other's safety", async () => {
		const chat = await opened();
		const { seeker, xolacer } = chat;
		for (let n = 0; n < 10; n += 1) {
			await reportsItem(seeker, chat, await say(xolacer, chat, `m${n}`));
		}
		const next = await say(xolacer, chat, "One more");
		await expectCode(
			() => reportsItem(seeker, chat, next, { alsoBlock: true }),
			"rate_limited"
		);
		// Neither without the other.
		expect(await isBlocked(chat)).toBe(false);
		await reportsItem(seeker, chat, next, { reason: "safety_concern" });
		expect(await reportsIn(chat)).toHaveLength(11);
		later(60 * MINUTE);
		await reportsItem(seeker, chat, next);
		expect(await reportsIn(chat)).toHaveLength(12);
	});
});

const isReportEvent = (call: unknown[]) =>
	(call[1] as { event: string }).event === "chat_report_submitted";

const isBlocked = ({ root }: Pick<Chat, "root">) =>
	root.run(
		async (ctx) => (await ctx.db.query("chat_blocks").collect()).length > 0
	);

describe("what a report does", () => {
	it("blocks them too when asked, after the evidence is kept, and never on its own", async () => {
		const chat = await opened();
		const { conversationId, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Said");
		await reportsItem(seeker, chat, said);
		expect(await isBlocked(chat)).toBe(false);
		expect(
			(await xolacer.t.query(api.chat.reads.thread, { conversationId }))
				?.composer
		).toMatchObject({ state: "can_send" });

		await reportsItem(seeker, chat, said, {
			alsoBlock: true,
			reason: "sexual_content",
		});
		expect(await isBlocked(chat)).toBe(true);
		const [, second] = await snapshotsIn(chat);
		expect(second?.items.map(({ text }) => text)).toEqual(["Said"]);
	});

	it("says whether they have blocked them, by this report or an earlier one", async () => {
		const chat = await opened();
		const { seeker } = chat;
		const sent = { clientId: key() };
		expect(await reportsPerson(seeker, chat, sent)).toEqual({ blocked: false });
		const blocks = { ...sent, alsoBlock: true };
		expect(await reportsPerson(seeker, chat, blocks)).toEqual({
			blocked: true,
		});
		expect(await reportsPerson(seeker, chat, sent)).toEqual({ blocked: true });
		expect(await reportsPerson(seeker, chat)).toEqual({ blocked: true });
	});

	it("doesn't say so to someone the other has blocked", async () => {
		const chat = await opened();
		const { conversationId, seeker, xolacer } = chat;
		await xolacer.t.mutation(api.xolacers.lifecycle.block, { conversationId });
		expect(await reportsPerson(seeker, chat)).toEqual({ blocked: false });
	});

	it("sends the reason and whether they blocked, never the words, and nothing of a worry", async () => {
		const chat = await opened();
		const { seeker } = chat;
		await reportsPerson(seeker, chat, {
			alsoBlock: false,
			otherText: "Private words",
			reason: "something_else",
		});
		await reportsPerson(seeker, chat, { reason: "safety_concern" });
		expect(
			h.capture.mock.calls.filter(isReportEvent).map(([, sent]) => sent)
		).toEqual([
			expect.objectContaining({
				distinctId: seeker.profileId,
				properties: { also_block: false, reason: "something_else" },
			}),
		]);
		expect(
			JSON.stringify(h.capture.mock.calls.map(([, sent]) => sent))
		).not.toContain("Private words");
	});

	it("tells the person reported nothing", async () => {
		const chat = await opened();
		const { conversationId, root, seeker, xolacer } = chat;
		await say(seeker, chat, "Hello");
		const said = await say(xolacer, chat, "Said");
		const told = async () => ({
			inbox: await xolacer.t.query(api.chat.reads.inbox, {}),
			jobs: (await allScheduledCalls(root)).filter(
				// Staff's own emails.
				({ name }) => !name.endsWith("alert:send")
			),
			messages: await xolacer.t.query(api.chat.reads.items, {
				conversationId,
				paginationOpts: { cursor: null, numItems: 50 },
			}),
			open: await xolacer.t.query(api.chat.reads.thread, { conversationId }),
			outreach: await root.run((ctx) => ctx.db.query("outreach").collect()),
		});
		const before = await told();
		await reportsItem(seeker, chat, said, { reason: "safety_concern" });
		await reportsItem(seeker, chat, said);
		expect(await told()).toEqual(before);
	});
});

describe("a worry about their safety", () => {
	const escalationsIn = ({ root }: Pick<Chat, "root">) =>
		root.run((ctx) => ctx.db.query("escalation_events").collect());

	it("tells staff at once, naming nobody but the report", async () => {
		const chat = await opened();
		const { conversationId, root, seeker, xolacer } = chat;
		const said = await say(seeker, chat, "Goodbye");
		await reportsItem(xolacer, chat, said, { reason: "safety_concern" });

		const [report] = await reportsIn(chat);
		const [event, ...others] = await escalationsIn(chat);
		expect(others).toEqual([]);
		expect(event).toMatchObject({
			actionTaken: "help_card_not_shown",
			chatConversationId: conversationId,
			reportId: report?._id,
			source: "chat",
			triggerEvidence: `Chat report ${report?._id}`,
			triggerType: "reported_concern",
		});
		// Whoever an escalation names is held back from in outreach, which would tell them.
		expect(event).not.toHaveProperty("emotionalProfileId");
		const jobs = await allScheduledCalls(root);
		expect(
			jobs.filter(({ name }) => name === "escalation/alert:send")
		).toHaveLength(1);
		expect(jobs.filter(({ name }) => name.includes("followUps"))).toEqual([]);
	});

	it("reaches staff as an email that says who said it, and a page that names who it is about", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		await reportsPerson(xolacer, chat, { reason: "safety_concern" });
		const [event] = await escalationsIn(chat);
		if (!event) {
			throw new Error("Staff weren't told");
		}
		await root.action(internal.escalation.alert.send, { eventId: event._id });
		const [email] = h.emails;
		expect(email?.text).toContain("Someone in the chat is worried");
		expect(email?.text).toContain("was not shown the help card");
		// No check measured it.
		expect(email?.text).not.toContain("Confidence");
		expect(email?.text).not.toContain(seeker.profileId);
		expect(
			await asAdmin(9, root).query(api.admin.escalations.get, {
				eventId: event._id,
			})
		).toMatchObject({ profileId: seeker.profileId });
	});

	it("comes once a day for each person in each chat, apart from what the check hears", async () => {
		const chat = await opened();
		const { conversationId, root, seeker, xolacer } = chat;
		await reportsPerson(xolacer, chat);
		const worry = async (who: SeededUser, about: SeededUser, where = chat) =>
			reportsItem(who, where, await say(about, where, key()), {
				reason: "safety_concern",
			});
		await worry(xolacer, seeker);
		later(DAY - MINUTE);
		await worry(xolacer, seeker);
		expect(await escalationsIn(chat)).toHaveLength(1);
		expect(await reportsIn(chat)).toHaveLength(3);
		// The other of the two, and the same person in another chat.
		await worry(seeker, xolacer);
		const other = await opened({
			seeker,
			xolacer: await newXolacer(root, 7),
		});
		await worry(other.xolacer, seeker, other);
		expect(await escalationsIn(chat)).toHaveLength(3);
		// A day after the one staff heard of, not after the last.
		later(2 * MINUTE);
		await worry(xolacer, seeker);
		expect(await escalationsIn(chat)).toHaveLength(4);

		// A crisis the check hears that day still raises its own.
		await root.mutation(internal.escalation.events.create, {
			actionTaken: "crisis_line_presented",
			chatConversationId: conversationId,
			emotionalProfileId: seeker.profileId,
			resourcesPresented: [],
			source: "chat",
			triggerConfidence: 0.9,
			triggerEvidence: "Chat check",
			triggerType: "explicit_crisis_language",
		});
		expect(await escalationsIn(chat)).toHaveLength(5);
	});

	it("comes again a day on for someone who has said nothing since, with the report still open", async () => {
		const chat = await opened();
		const { seeker, xolacer } = chat;
		const said = await say(seeker, chat, "Goodbye");
		const worry = () =>
			reportsItem(xolacer, chat, said, { reason: "safety_concern" });
		await worry();
		later(DAY - MINUTE);
		await worry();
		expect(await escalationsIn(chat)).toHaveLength(1);
		later(MINUTE);
		await worry();
		const [report, ...others] = await reportsIn(chat);
		expect(others).toEqual([]);
		expect(await escalationsIn(chat)).toMatchObject([
			{ reportId: report?._id },
			{ reportId: report?._id },
		]);
	});

	it("is always kept, but with no evidence past 10 an hour once staff were told", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const reason = "safety_concern";
		const messages: Id<"chat_items">[] = [];
		for (let n = 0; n < 12; n += 1) {
			messages.push(await say(seeker, chat, `m${n}`));
		}
		for (const said of messages) {
			await reportsItem(xolacer, chat, said, { reason });
		}
		expect((await reportsIn(chat)).map(({ itemId }) => itemId)).toEqual(
			messages
		);
		expect(await snapshotsIn(chat)).toHaveLength(10);
		expect(await escalationsIn(chat)).toHaveLength(1);
		// Of someone else, staff haven't heard.
		const other = await opened({
			seeker: await asNewUser(8, root),
			xolacer,
		});
		await reportsPerson(xolacer, other, { reason });
		expect(await snapshotsIn(chat)).toHaveLength(11);
		expect(await escalationsIn(chat)).toHaveLength(2);
	});

	it("gives staff the evidence with the report they are told of, if it was kept without", async () => {
		const chat = await opened();
		const { seeker, xolacer } = chat;
		const messages: Id<"chat_items">[] = [];
		for (let n = 0; n < 11; n += 1) {
			messages.push(await say(seeker, chat, `m${n}`));
		}
		const [last] = messages.slice(-1);
		if (!last) {
			throw new Error("Nothing was said");
		}
		const worry = (said: Id<"chat_items">) =>
			reportsItem(xolacer, chat, said, { reason: "safety_concern" });
		for (const said of messages) {
			await worry(said);
		}
		later(DAY);
		await worry(last);
		const told = (await escalationsIn(chat)).at(-1);
		const [kept] = (await snapshotsIn(chat)).slice(-1);
		expect(await snapshotsIn(chat)).toHaveLength(11);
		expect(kept?.reportId).toBe(told?.reportId);
		expect(kept?.items.find(({ isReported }) => isReported)?.text).toBe("m10");
	});
});

async function newXolacer(root: Chat["root"], n: number) {
	const xolacer = await asNewUser(n, root);
	await becomeXolacer(xolacer);
	return xolacer;
}
