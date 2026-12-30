// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { deleteAccounts } from "../../test/deletion.helpers";
import { openChat, pairWithLimits } from "../../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	type SeededUser,
} from "../../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	pushNotificationsMock,
	rateLimiterMock,
	revenuecatMock,
} from "../../test/mocks.helpers";
// The fake clock doesn't wait for a job's module to load, so these are loaded already.
import "../../xolacers/ban";
import "./retention";

vi.mock("./check", (original) =>
	chatCheckMock(original<typeof import("./check")>)
);
vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../lib/rateLimits", () => rateLimiterMock());
vi.mock("../../lib/pushNotifications", (original) =>
	pushNotificationsMock(original)
);
vi.mock("../../posthog", () => posthogMock());
vi.mock("../../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../../revenuecat", () => revenuecatMock());

/** What the daily sweep deletes, and what it holds on to (ADR 0016, `docs/plan/chat-v1.md` §5.6). */

const NOW = Date.UTC(2026, 11, 28, 12);
const DAY = 86_400_000;

type Chat = Awaited<ReturnType<typeof openChat>>;
type Root = Chat["root"];
type Restriction = Doc<"moderation_restrictions">;

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

const staff = (root: Root) => asAdmin(9, root);
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
/** One run of the sweep, with all it goes on to, in no time at all. */
async function sweep(root: Root) {
	const at = Date.now();
	await root.mutation(internal.chat.moderation.retention.run, {});
	await vi.advanceTimersByTimeAsync(2000);
	vi.setSystemTime(at);
}
/** That many days on, with the sweep run on each. */
async function daysOn(root: Root, days: number) {
	for (let day = 0; day < days; day += 1) {
		later(DAY);
		await sweep(root);
	}
}

let keys = 0;
const key = () => {
	keys += 1;
	return `key-${keys}`;
};
async function say({ t }: SeededUser, { conversationId }: Chat, text: string) {
	const { itemId } = await t.mutation(api.chat.messages.send, {
		clientId: key(),
		conversationId,
		text,
	});
	return { conversationId, itemId };
}
type Said = Awaited<ReturnType<typeof say>>;
const remove = ({ t }: SeededUser, said: Said) =>
	t.mutation(api.chat.messages.remove, said);
const edit = ({ t }: SeededUser, said: Said, text: string) =>
	t.mutation(api.chat.messages.edit, { ...said, text });
const reports = (
	{ t }: SeededUser,
	said: Said,
	more: { otherText?: string; reason?: "harassment" | "something_else" } = {}
) =>
	t.action(api.chat.reports.reportItem, {
		alsoBlock: false,
		clientId: key(),
		reason: "harassment",
		...said,
		...more,
	});
const reportIn = async (root: Root) => {
	const [report] = await root.run((ctx) =>
		ctx.db.query("moderation_reports").order("desc").take(1)
	);
	return report._id;
};
const decide = (
	root: Root,
	reportId: Id<"moderation_reports">,
	action: "ban" | "dismiss" | "hide" = "dismiss"
) => staff(root).mutation(api.admin.chatReports.decide, { action, reportId });
const heldIn = async (root: Root) =>
	(await root.run((ctx) => ctx.db.query("chat_removed_text").collect())).map(
		({ parts: [part] }) => part?.text
	);
const evidenceOf = (root: Root, reportId: Id<"moderation_reports">) =>
	staff(root).mutation(api.admin.chatReports.openReport, {
		openId: key(),
		reportId,
	});
const snapshotsIn = (root: Root) =>
	root.run((ctx) => ctx.db.query("moderation_snapshots").collect());

describe("words that were removed", () => {
	it("go 30 days after a delete or an edit, and not a day before", async () => {
		const chat = await openChat();
		const { root, seeker } = chat;
		await remove(seeker, await say(seeker, chat, "Deleted"));
		await edit(seeker, await say(seeker, chat, "Edited"), "New words");
		await daysOn(root, 29);
		expect(await heldIn(root)).toEqual(["Deleted", "Edited"]);
		await daysOn(root, 1);
		expect(await heldIn(root)).toEqual([]);
	});

	it("go from announcements too", async () => {
		const { root } = await asNewUser(1);
		await staff(root).mutation(api.admin.announcements.publish, {
			clientId: "a",
			text: "The tent opens at six.",
		});
		const said = await root.run((ctx) => ctx.db.query("chat_items").first());
		await staff(root).mutation(api.admin.announcements.remove, {
			itemId: said?._id as string,
		});
		expect(await heldIn(root)).toEqual(["The tent opens at six."]);
		await daysOn(root, 30);
		expect(await heldIn(root)).toEqual([]);
	});

	it("stay while a report of their author is open, and 30 days after it closes", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const cruel = await say(xolacer, chat, "Cruel");
		const other = await say(xolacer, chat, "Something else");
		await reports(seeker, cruel);
		await remove(xolacer, other);
		await remove(seeker, await say(seeker, chat, "The reporter's own"));
		await daysOn(root, 45);
		expect(await heldIn(root)).toEqual(["Something else"]);
		// It can still be reported, all that time.
		await expect(reports(seeker, other)).resolves.toBeDefined();
		const both = await root.run((ctx) =>
			ctx.db.query("moderation_reports").collect()
		);
		for (const { _id } of both) {
			await decide(root, _id);
		}
		await daysOn(root, 29);
		expect(await heldIn(root)).toEqual(["Something else"]);
		await daysOn(root, 1);
		expect(await heldIn(root)).toEqual([]);
	});

	const until = (days: number) => ({
		endsAt: NOW + days * DAY,
		kind: "restrict" as const,
		until: NOW + days * DAY,
	});
	const ban = { endsAt: Number.POSITIVE_INFINITY, kind: "ban" as const };
	it.each<[string, Partial<Restriction> & Pick<Restriction, "kind">, number]>([
		["a restriction that ran out", until(20), 50],
		["one lifted early", { ...until(20), liftedAt: NOW + 5 * DAY }, 35],
		// A ban never ends, so it counts from the day it was made.
		["a ban", { ...ban, createdAt: NOW + 10 * DAY }, 40],
		["a ban lifted later", { ...ban, liftedAt: NOW + 25 * DAY }, 30],
	])("stay 30 days after %s", async (_, row, days) => {
		const chat = await openChat();
		const { root, seeker } = chat;
		await remove(seeker, await say(seeker, chat, "Deleted"));
		await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: NOW,
				profileId: seeker.profileId,
				...row,
			})
		);
		await daysOn(root, days - 1);
		expect(await heldIn(root)).toEqual(["Deleted"]);
		await daysOn(root, 1);
		expect(await heldIn(root)).toEqual([]);
	});

	it.each([
		["a ban made while they were restricted", {}, 31],
		// The restriction stops them again, so it is what counts.
		[
			"the restriction, where the ban was lifted",
			{ liftedAt: NOW + 3 * DAY },
			60,
		],
	])("stay 30 days after %s", async (_, lifted, days) => {
		const chat = await openChat();
		const { root, seeker } = chat;
		await remove(seeker, await say(seeker, chat, "Deleted"));
		await root.run(async (ctx) => {
			const { profileId } = seeker;
			const by = "staff" as const;
			await ctx.db.insert("moderation_restrictions", {
				by,
				createdAt: NOW,
				profileId,
				...until(30),
			});
			await ctx.db.insert("moderation_restrictions", {
				by,
				createdAt: NOW + DAY,
				profileId,
				...ban,
				...lifted,
			});
		});
		await daysOn(root, days - 1);
		expect(await heldIn(root)).toEqual(["Deleted"]);
		await daysOn(root, 1);
		expect(await heldIn(root)).toEqual([]);
	});

	it("stay held between two runs, one that is late and one that never came too", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await remove(seeker, await say(seeker, chat, "Held"));
		await reports(xolacer, await say(seeker, chat, "Reported"));
		for (let run = 1; run <= 45; run += 1) {
			later(DAY + 10_000);
			const [held] = await root.run((ctx) =>
				ctx.db.query("chat_removed_text").collect()
			);
			expect(held?.purgeAfter).toBeGreaterThan(Date.now());
			if (run % 7 !== 0) {
				await sweep(root);
			}
		}
	});

	it("never leave an older version behind to pass for the last words", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker } = chat;
		const { itemId } = await say(seeker, chat, "Gone");
		await root.run(async (ctx) => {
			for (const [text, removedAt, purgeAfter] of [
				["First", NOW, NOW + 90 * DAY],
				["Last", NOW + 1, NOW + DAY],
			] as const) {
				await ctx.db.insert("chat_removed_text", {
					authorProfileId: seeker.profileId,
					conversationId,
					itemId,
					parts: [{ text, type: "text" }],
					purgeAfter,
					reason: "edited",
					removedAt,
				});
			}
		});
		await daysOn(root, 1);
		expect(await heldIn(root)).toEqual([]);
	});

	it("go however many there are, past one that can't be looked up", async () => {
		const pair = await pairWithLimits();
		const chat = await openChat(pair);
		const { root, seeker, xolacer } = chat;
		const { conversationId, itemId } = await say(seeker, chat, "Hi");
		const { itemId: theirs } = await say(xolacer, chat, "Hello");
		const row = {
			conversationId,
			itemId,
			purgeAfter: NOW,
			reason: "deleted" as const,
		};
		// More restrictions than one transaction reads here, so theirs fails each time.
		for (let n = 0; n < 260; n += 1) {
			await root.run((ctx) =>
				ctx.db.insert("moderation_restrictions", {
					by: "staff",
					createdAt: 0,
					kind: "restrict",
					profileId: xolacer.profileId,
					until: 0,
				})
			);
		}
		const hold = (
			who: SeededUser,
			text: string,
			at: number,
			of: Id<"chat_items"> = itemId
		) =>
			root.run((ctx) =>
				ctx.db.insert("chat_removed_text", {
					...row,
					authorProfileId: who.profileId,
					itemId: of,
					parts: [{ text, type: "text" }],
					removedAt: at,
				})
			);
		await hold(xolacer, "Stuck", 0, theirs);
		for (let n = 0; n < 60; n += 1) {
			await hold(seeker, `Old ${n}`, n);
		}
		const logged = vi.spyOn(console, "error").mockReturnValue();
		await sweep(root);
		expect(await heldIn(root)).toEqual(["Stuck"]);
		expect(logged).toHaveBeenCalled();
		expect(JSON.stringify(logged.mock.calls)).not.toContain("Stuck");
	});
});

describe("what a closed report keeps", () => {
	it("goes together 30 days after, and the report stays", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const said = await say(xolacer, chat, "Cruel");
		await reports(seeker, said, {
			otherText: "They frightened me",
			reason: "something_else",
		});
		const reportId = await reportIn(root);
		await daysOn(root, 60);
		await decide(root, reportId);
		// More than one batch, which closing it never came to.
		await root.run(async (ctx) => {
			for (let n = 0; n < 12; n += 1) {
				await ctx.db.insert("moderation_snapshots", {
					frozenAt: NOW,
					items: [],
					reportId,
				});
			}
		});
		await daysOn(root, 29);
		expect((await evidenceOf(root, reportId)).otherText).toBe(
			"They frightened me"
		);
		expect(await snapshotsIn(root)).toHaveLength(13);
		later(DAY);
		// Before the sweep has come by, too.
		const due = await evidenceOf(root, reportId);
		expect([due.copies, due.otherText]).toEqual([[], undefined]);
		await sweep(root);
		expect(await snapshotsIn(root)).toEqual([]);
		const report = await root.run((ctx) =>
			ctx.db.get("moderation_reports", reportId)
		);
		expect(report).toMatchObject({
			action: "dismiss",
			reason: "something_else",
		});
		expect(report?.otherText).toBeUndefined();
	});

	it("goes from one with no copy of the chat too", async () => {
		const { profileId, root } = await asNewUser(1);
		const reportId = await root.run((ctx) =>
			ctx.db.insert("moderation_reports", {
				createdAt: NOW,
				otherText: "I am worried",
				priority: "normal",
				reason: "something_else",
				source: "member",
				status: "open",
				subjectProfileId: profileId,
			})
		);
		await decide(root, reportId);
		await daysOn(root, 30);
		expect(
			(await root.run((ctx) => ctx.db.get("moderation_reports", reportId)))
				?.otherText
		).toBeUndefined();
	});

	it("goes from one closed before reports said when", async () => {
		const { profileId, root } = await asNewUser(1);
		await root.run(async (ctx) => {
			const reportId = await ctx.db.insert("moderation_reports", {
				action: "dismiss",
				createdAt: 0,
				priority: "normal",
				reason: "harassment",
				resolvedAt: NOW - 30 * DAY,
				source: "member",
				status: "dismissed",
				subjectProfileId: profileId,
			});
			await ctx.db.insert("moderation_snapshots", {
				frozenAt: 0,
				items: [],
				purgeAfter: NOW,
				reportId,
			});
		});
		await sweep(root);
		expect(await snapshotsIn(root)).toEqual([]);
	});

	it("leaves staff's notes for a year from when it was closed, late ones too", async () => {
		const { profileId, root } = await asNewUser(1);
		const reportId = await root.run((ctx) =>
			ctx.db.insert("moderation_reports", {
				createdAt: NOW,
				priority: "normal",
				reason: "harassment",
				source: "member",
				status: "open",
				subjectProfileId: profileId,
			})
		);
		const note = (text: string) =>
			staff(root).mutation(api.admin.chatReports.addNote, { reportId, text });
		const notes = async () =>
			(
				await staff(root).query(api.admin.chatReports.get, { reportId })
			)?.notes.map(({ text }) => text);
		await note("First look");
		await decide(root, reportId);
		await daysOn(root, 31);
		await note("Seen again");
		later(330 * DAY);
		await sweep(root);
		expect(await notes()).toEqual(["First look", "Seen again"]);
		await daysOn(root, 5);
		expect(await notes()).toEqual([]);
		// One written after that isn't gone the next day, nor there for good.
		await note("A year on");
		await daysOn(root, 29);
		expect(await notes()).toEqual(["A year on"]);
		await daysOn(root, 1);
		expect(await notes()).toEqual([]);
	});
});

it("deletes who read a report's evidence after a year, and no decision", async () => {
	const { root } = await asNewUser(1);
	await root.run(async (ctx) => {
		for (let n = 0; n < 250; n += 1) {
			await ctx.db.insert("admin_audit_log", {
				action: "chat_evidence_viewed",
				adminClerkUserId: "staff",
				at: NOW - 365 * DAY - 1,
			});
		}
		for (const [action, at] of [
			["chat_evidence_viewed", NOW - 364 * DAY],
			["chat_report_ban", 0],
			["letter_viewed", 0],
		] as const) {
			await ctx.db.insert("admin_audit_log", {
				action,
				adminClerkUserId: "staff",
				at,
			});
		}
	});
	await sweep(root);
	const left = await root.run((ctx) =>
		ctx.db.query("admin_audit_log").collect()
	);
	expect(left.map(({ action }) => action)).toEqual([
		"chat_evidence_viewed",
		"chat_report_ban",
		"letter_viewed",
	]);
});

describe("what stopped someone whose account is deleted", () => {
	const restrictionsIn = (root: Root) =>
		root.run((ctx) => ctx.db.query("moderation_restrictions").collect());

	it("holds their words as long as it would have, and then goes with them", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await say(xolacer, chat, "Something cruel");
		await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: NOW,
				endsAt: NOW + 7 * DAY,
				kind: "restrict",
				profileId: xolacer.profileId,
				until: NOW + 7 * DAY,
			})
		);
		await deleteAccounts(xolacer);
		await daysOn(root, 36);
		expect(await heldIn(root)).toEqual(["Something cruel"]);
		expect(await restrictionsIn(root)).toHaveLength(1);
		await daysOn(root, 3);
		expect(await heldIn(root)).toEqual([]);
		expect(await restrictionsIn(root)).toEqual([]);
		expect(
			await seeker.t.query(api.chat.reads.thread, {
				conversationId: chat.conversationId,
			})
		).not.toBeNull();
	});

	it("waits for words still to be held, though nothing is yet", async () => {
		const { root, xolacer } = await openChat();
		await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: NOW,
				endsAt: NOW + DAY,
				kind: "restrict",
				profileId: xolacer.profileId,
				until: NOW + DAY,
			})
		);
		await deleteAccounts(xolacer);
		await daysOn(root, 28);
		expect(await restrictionsIn(root)).toHaveLength(1);
		await daysOn(root, 3);
		expect(await restrictionsIn(root)).toEqual([]);
	});

	it("stays on someone who signed in again before their account was gone", async () => {
		const { root, xolacer } = await openChat();
		await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				accountDeletedAt: NOW,
				by: "staff",
				createdAt: NOW,
				endsAt: Number.POSITIVE_INFINITY,
				kind: "ban",
				profileId: xolacer.profileId,
			})
		);
		await daysOn(root, 31);
		expect(await restrictionsIn(root)).toHaveLength(1);
	});
});

describe("a ban in force", () => {
	const statusOf = async ({ conversationId, root }: Chat) =>
		(await root.run((ctx) => ctx.db.get("chat_conversations", conversationId)))
			?.status;
	const banOf = ({ profileId, root }: SeededUser, more: Partial<Restriction>) =>
		root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: NOW,
				endsAt: Number.POSITIVE_INFINITY,
				kind: "ban",
				profileId,
				...more,
			})
		);

	it("ends a chat it had left open", async () => {
		const chat = await openChat();
		await banOf(chat.xolacer, {});
		await sweep(chat.root);
		expect(await statusOf(chat)).toBe("closed");
	});

	it("ends the others past one that can't be ended", async () => {
		const broken = await openChat();
		const { root, xolacer } = broken;
		const good = await openChat({ seeker: await asNewUser(3, root), xolacer });
		await root.run((ctx) =>
			ctx.db.delete("chat_conversations", broken.conversationId)
		);
		await banOf(xolacer, {});
		const said = vi.spyOn(console, "error").mockReturnValue();
		await sweep(root);
		expect(await statusOf(good)).toBe("closed");
		expect(said).toHaveBeenCalledWith("Chat retention: 1 left of bans");
	});

	it("ends none once it was lifted, for someone only restricted, or with the switch off", async () => {
		const lifted = await openChat();
		await banOf(lifted.xolacer, { liftedAt: NOW });
		await banOf(lifted.seeker, {
			endsAt: NOW + DAY,
			kind: "restrict",
			until: NOW + DAY,
		});
		await sweep(lifted.root);
		expect(await statusOf(lifted)).toBe("open");

		const off = await openChat();
		await banOf(off.xolacer, {});
		vi.stubEnv("CHAT_V1_LIVE", "");
		await sweep(off.root);
		expect(await statusOf(off)).toBe("open");
	});
});
