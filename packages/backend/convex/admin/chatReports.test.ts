// @vitest-environment edge-runtime
import type { FunctionReturnType } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { drainReportsMade } from "../chat/moderation/reports";
import { deleteAccounts } from "../test/deletion.helpers";
import {
	allScheduledCalls,
	expectCode,
	manyOf,
	openChat,
	pairWithLimits,
	requestedPair,
} from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	asUnauthed,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../chat/moderation/check", (original) =>
	chatCheckMock(original<typeof import("../chat/moderation/check")>)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
// This file's own imports load it before the helpers are ready.
vi.mock("../lib/rateLimits", async () =>
	(await import("../test/mocks.helpers")).rateLimiterMock()
);
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock());

/** Staff's side of chat reports (`docs/plan/chat-v1.md` §5.5). */

const NOW = Date.UTC(2026, 11, 28, 12);
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const STAFF = makeIdentity(9).subject;
const OTHER_STAFF = makeIdentity(8).subject;
const { chatReports } = api.admin;

type Chat = Awaited<ReturnType<typeof openChat>>;
type Root = Chat["root"];
type Report = Doc<"moderation_reports">;
type Show = (typeof chatReports.listQueue)["_args"]["show"];
type Reason = (typeof api.chat.reports.reportPerson)["_args"]["reason"];

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

const staff = (root: Root) => asAdmin(9, root);
const otherStaff = (root: Root) => asAdmin(8, root);
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
let keys = 0;
const key = () => {
	keys += 1;
	return `key-${keys}`;
};

async function say({ t }: SeededUser, { conversationId }: Chat, text: string) {
	later(1000);
	const { itemId } = await t.mutation(api.chat.messages.send, {
		clientId: key(),
		conversationId,
		text,
	});
	return itemId;
}

const reportsIn = (root: Root) =>
	root.run((ctx) => ctx.db.query("moderation_reports").collect());
/** The one report made by `make`. */
async function made(root: Root, make: () => Promise<unknown>) {
	const before = new Set((await reportsIn(root)).map(({ _id }) => _id));
	await make();
	const [report] = (await reportsIn(root)).filter(
		({ _id }) => !before.has(_id)
	);
	if (!report) {
		throw new Error("No report was made");
	}
	return report._id;
}
const reported = (
	{ t }: SeededUser,
	{ conversationId, root }: Chat,
	itemId?: Id<"chat_items">,
	said: { otherText?: string; reason?: Reason } = {}
) => {
	const args = {
		alsoBlock: false,
		clientId: key(),
		conversationId,
		reason: "harassment" as const,
		...said,
	};
	return made(root, () =>
		itemId
			? t.action(api.chat.reports.reportItem, { ...args, itemId })
			: t.action(api.chat.reports.reportPerson, args)
	);
};

/** A chat where the Xolacer said something and the seeker reported it. */
async function withReport() {
	const chat = await openChat();
	const itemId = await say(chat.xolacer, chat, "Something cruel");
	const reportId = await reported(chat.seeker, chat, itemId);
	return { ...chat, itemId, reportId };
}

/** One a test needs no chat for. */
const bare = (
	root: Root,
	subjectProfileId: Id<"emotional_profiles">,
	more: Partial<Report> = {}
) =>
	root.run((ctx) =>
		ctx.db.insert("moderation_reports", {
			createdAt: Date.now(),
			priority: "normal",
			reason: "harassment",
			source: "member",
			status: "open",
			subjectProfileId,
			...more,
		})
	);

const get = async (root: Root, reportId: string) => {
	const report = await staff(root).query(chatReports.get, { reportId });
	if (!report) {
		throw new Error("No such report");
	}
	return report;
};
const open = (root: Root, reportId: string, openId = key()) =>
	staff(root).mutation(chatReports.openReport, { openId, reportId });
const decide = (root: Root, reportId: string, action: "dismiss" | "hide") =>
	staff(root).mutation(chatReports.decide, { action, reportId });
const list = async (root: Root, show: Show, numItems = 50) =>
	(
		await staff(root).query(chatReports.listQueue, {
			paginationOpts: { cursor: null, numItems },
			show,
		})
	).page;
const audited = (root: Root) =>
	root.run((ctx) => ctx.db.query("admin_audit_log").collect());
const snapshotsIn = (root: Root) =>
	root.run((ctx) => ctx.db.query("moderation_snapshots").collect());
const seenBy = async ({ t }: SeededUser, { conversationId }: Chat) =>
	(
		await t.query(api.chat.reads.items, {
			conversationId,
			paginationOpts: { cursor: null, numItems: 50 },
		})
	).page;

// Who may call each of these: `admin.test.ts`, for every admin function.

it("works while the chat is off", async () => {
	const { reportId, root } = await withReport();
	vi.stubEnv("CHAT_V1_LIVE", "false");
	expect(await list(root, "xolacer")).toHaveLength(1);
	expect((await open(root, reportId)).copies).toHaveLength(1);
	expect(await decide(root, reportId, "hide")).toMatchObject({
		changed: true,
	});
});

describe("the queue", () => {
	it("has each priority by itself, the longest waiting first, and when each is due", async () => {
		const { profileId, root } = await asNewUser(1);
		for (const [at, priority] of [
			[3, "severe"],
			[1, "severe"],
			[2, "xolacer"],
			[4, "normal"],
			[0, "normal"],
		] as const) {
			await bare(root, profileId, { createdAt: NOW + at, priority });
		}
		await bare(root, profileId, { priority: "severe", status: "dismissed" });
		const due = async (show: Show) =>
			(await list(root, show)).map(({ createdAt, dueAt }) => [
				createdAt - NOW,
				(dueAt - createdAt) / HOUR,
			]);
		expect(await due("severe")).toEqual([
			[1, 24],
			[3, 24],
		]);
		expect(await due("xolacer")).toEqual([[2, 24]]);
		expect(await due("normal")).toEqual([
			[0, 72],
			[4, 72],
		]);
	});

	it("pages through one priority in order, with nothing twice", async () => {
		const { profileId, root } = await asNewUser(1);
		for (let n = 0; n < 5; n += 1) {
			await bare(root, profileId, { createdAt: NOW + n });
		}
		const seen: number[] = [];
		let cursor: string | null = null;
		for (let page = 0; page < 3; page += 1) {
			const result: FunctionReturnType<typeof chatReports.listQueue> =
				await staff(root).query(chatReports.listQueue, {
					paginationOpts: { cursor, numItems: 2 },
					show: "normal",
				});
			seen.push(...result.page.map(({ createdAt }) => createdAt - NOW));
			cursor = result.continueCursor;
		}
		expect(seen).toEqual([0, 1, 2, 3, 4]);
	});

	it("has the closed ones, the last closed first, with how each was", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const first = await reported(seeker, chat, await say(xolacer, chat, "One"));
		const second = await reported(
			seeker,
			chat,
			await say(xolacer, chat, "Two")
		);
		await decide(root, second, "hide");
		later(HOUR);
		await decide(root, first, "dismiss");
		expect(await list(root, "xolacer")).toEqual([]);
		expect(await list(root, "closed")).toMatchObject([
			{ _id: first, action: "dismiss", status: "dismissed" },
			{ _id: second, action: "hide", status: "actioned" },
		]);
	});

	it("names who it is about as the chat does, and nothing that was said", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await say(xolacer, chat, "Secret words");
		await reported(seeker, chat, undefined, {
			otherText: "Private reason",
			reason: "something_else",
		});
		await reported(xolacer, chat);
		const queue = [
			...(await list(root, "xolacer")),
			...(await list(root, "normal")),
		];
		expect(queue.map(({ about }) => about)).toEqual([
			{ isDeleted: false, name: "River", role: "xolacer" },
			{ isDeleted: false, name: "Camper AB12", role: "seeker" },
		]);
		expect(JSON.stringify(queue)).not.toContain("Secret");
		expect(JSON.stringify(queue)).not.toContain("Private");
	});
});

describe("opening a report", () => {
	it("gives what was said, and leaves a row of who opened it", async () => {
		const { conversationId, itemId, reportId, root, xolacer } =
			await withReport();
		await xolacer.t.mutation(api.chat.messages.edit, {
			conversationId,
			itemId,
			text: "Something nice",
		});
		const { copies, hasOlder } = await open(root, reportId, "visit");
		expect(hasOlder).toBe(false);
		expect(copies).toEqual([
			{
				frozenAt: expect.any(Number),
				items: [
					expect.objectContaining({
						by: { name: "River", role: "xolacer" },
						isReported: true,
						revisions: [],
						text: "Something cruel",
					}),
				],
				page: undefined,
			},
		]);
		expect(await audited(root)).toEqual([
			expect.objectContaining({
				action: "chat_evidence_viewed",
				adminClerkUserId: STAFF,
				at: Date.now(),
				openId: "visit",
				reportId,
			}),
		]);
		expect(JSON.stringify(await audited(root))).not.toContain("cruel");
	});

	it("leaves one row a visit: none more for a repeat, one for another visit or person", async () => {
		const { reportId, root } = await withReport();
		await Promise.all([
			open(root, reportId, "visit"),
			open(root, reportId, "visit"),
		]);
		expect(await audited(root)).toHaveLength(1);
		await open(root, reportId, "later visit");
		expect(await audited(root)).toHaveLength(2);
		await otherStaff(root).mutation(chatReports.openReport, {
			openId: "visit",
			reportId,
		});
		expect(await audited(root)).toMatchObject([
			{ adminClerkUserId: STAFF },
			{ adminClerkUserId: STAFF },
			{ adminClerkUserId: OTHER_STAFF },
		]);
		// An old key is no way round it.
		later(DAY);
		await open(root, reportId, "later visit");
		expect(await audited(root)).toHaveLength(4);
	});

	it("is the only way to the words: nothing else gives any", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat, "Secret words");
		await xolacer.t.mutation(api.chat.messages.edit, {
			conversationId,
			itemId,
			text: "Secret edit",
		});
		const first = await reported(seeker, chat, itemId, {
			otherText: "Secret reason",
			reason: "something_else",
		});
		const second = await reported(seeker, chat, itemId);
		const answers = [
			await get(root, first),
			await get(root, second),
			await staff(root).mutation(chatReports.addNote, {
				reportId: first,
				text: "Seen",
			}),
			await decide(root, first, "hide"),
			await decide(root, first, "hide"),
			await list(root, "xolacer"),
			await list(root, "closed"),
		];
		expect(JSON.stringify(answers)).not.toContain("Secret");
		expect(
			(await audited(root)).filter(
				({ action }) => action === "chat_evidence_viewed"
			)
		).toEqual([]);
		expect(await open(root, first)).toMatchObject({
			copies: [
				{
					items: [
						{ revisions: [{ text: "Secret words" }], text: "Secret edit" },
					],
				},
			],
			otherText: "Secret reason",
		});
	});

	it("gives a Xolacer's page as it was, on a report made from it", async () => {
		const { root, seeker, xolacer } = await requestedPair();
		const change = (to: { bio?: string; specialties?: ["sleep"] }) =>
			root.run(async (ctx) => {
				const page = await ctx.db.query("xolacer_profiles").first();
				if (page) {
					await ctx.db.patch("xolacer_profiles", page._id, to);
				}
			});
		await change({ specialties: ["sleep"] });
		const reportId = await made(root, () =>
			seeker.t.action(api.xolacers.beforeChat.reportXolacer, {
				alsoBlock: false,
				clientId: key(),
				reason: "outside_role",
				xolacerProfileId: xolacer.profileId,
			})
		);
		await change({ bio: "New" });
		expect((await open(root, reportId)).copies).toMatchObject([
			{ items: [], page: { bio: "", name: "River", specialties: ["Sleep"] } },
		]);
		expect(await get(root, reportId)).toMatchObject({
			about: { name: "River", role: "xolacer" },
			reporter: { name: "Camper AB12", role: "seeker" },
		});
	});

	it("names a seeker reported from their request, before there is a chat", async () => {
		const { requestId, root, xolacer } = await requestedPair();
		const reportId = await made(root, () =>
			xolacer.t.action(api.xolacers.beforeChat.reportAsker, {
				alsoBlock: false,
				clientId: key(),
				reason: "harassment",
				requestId,
			})
		);
		expect(await get(root, reportId)).toMatchObject({
			about: { name: "Camper AB12", role: "seeker" },
			reporter: { name: "River", role: "xolacer" },
		});
		expect((await open(root, reportId)).copies).toMatchObject([{ items: [] }]);
	});

	it("makes up no name for that seeker once their account is deleted", async () => {
		const { requestId, root, seeker, xolacer } = await requestedPair();
		const reportId = await made(root, () =>
			xolacer.t.action(api.xolacers.beforeChat.reportAsker, {
				alsoBlock: false,
				clientId: key(),
				reason: "harassment",
				requestId,
			})
		);
		await xolacer.t.mutation(api.xolacers.requests.accept, { requestId });
		await deleteAccounts(seeker);
		expect((await get(root, reportId)).about).toEqual({
			isDeleted: true,
			role: "seeker",
		});
	});

	it("gives every copy the check made, the oldest first, and says when there are more", async () => {
		const { profileId, root } = await asNewUser(1);
		const reportId = await bare(root, profileId);
		const copy = (n: number) =>
			root.run((ctx) =>
				ctx.db.insert("moderation_snapshots", {
					frozenAt: NOW + n,
					items: [],
					reportId,
				})
			);
		for (let n = 0; n < 8; n += 1) {
			await copy(n);
		}
		const opened = await open(root, reportId);
		expect(opened.hasOlder).toBe(false);
		expect(opened.copies.map(({ frozenAt }) => frozenAt - NOW)).toEqual([
			0, 1, 2, 3, 4, 5, 6, 7,
		]);
		await copy(8);
		const again = await open(root, reportId);
		expect(again.hasOlder).toBe(true);
		expect(again.copies[0]?.frozenAt).toBe(NOW + 1);
	});

	it("opens one with no copy, and one whose copy is due to go", async () => {
		const { reportId, root, xolacer } = await withReport();
		expect(
			(await open(root, await bare(root, xolacer.profileId))).copies
		).toEqual([]);
		await decide(root, reportId, "dismiss");
		later(30 * DAY - 1);
		expect((await open(root, reportId)).copies).toHaveLength(1);
		later(1);
		expect((await open(root, reportId)).copies).toEqual([]);
	});

	it("knows an address that is none", async () => {
		const root = asUnauthed();
		const { profileId } = await asNewUser(1, root);
		const gone = await bare(root, profileId);
		await root.run((ctx) => ctx.db.delete("moderation_reports", gone));
		for (const reportId of ["", "nonsense", profileId, gone]) {
			expect(await staff(root).query(chatReports.get, { reportId })).toBeNull();
			await expectCode(() => open(root, reportId), "report_not_found");
			await expectCode(
				() => decide(root, reportId, "dismiss"),
				"report_not_found"
			);
		}
		expect(await audited(root)).toEqual([]);
	});
});

describe("what staff see beside it", () => {
	it("has the reports of them, their restrictions, and others of the same message", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat, "Something cruel");
		const old = await reported(seeker, chat);
		await decide(root, old, "dismiss");
		later(1000);
		const reportId = await reported(seeker, chat, itemId);
		later(1000);
		const same = await reported(seeker, chat, itemId, { reason: "money" });
		await reported(xolacer, chat);
		await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: NOW,
				kind: "restrict",
				profileId: xolacer.profileId,
				until: NOW + DAY,
			})
		);
		const report = await get(root, reportId);
		expect(report.history.map(({ _id }) => _id)).toEqual([same, old]);
		expect(report.history[1]).toMatchObject({ status: "dismissed" });
		expect(report.sameMessage.map(({ _id }) => _id)).toEqual([same]);
		expect(report.restrictions).toMatchObject([
			{ kind: "restrict", until: NOW + DAY },
		]);
	});

	it("never reads through all there is about someone", async () => {
		const chat = await openChat(await pairWithLimits());
		const { conversationId, root, seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat, "Something cruel");
		const reportId = await reported(seeker, chat, itemId);
		await manyOf(root, "moderation_reports", () => ({
			conversationId,
			createdAt: NOW,
			itemId,
			priority: "xolacer" as const,
			reason: "money" as const,
			source: "member" as const,
			status: "open" as const,
			subjectProfileId: xolacer.profileId,
		}));
		const report = await get(root, reportId);
		expect(report.history).toHaveLength(20);
		expect(report.sameMessage).toHaveLength(20);
		expect(await list(root, "xolacer", 10)).toHaveLength(10);
		await decide(root, reportId, "hide");
	});

	it("links the escalation of a safety worry", async () => {
		const chat = await openChat();
		const { root, seeker } = chat;
		const worry = await reported(seeker, chat, undefined, {
			reason: "safety_concern",
		});
		const { escalationId = "" } = await get(root, worry);
		expect(
			await staff(root).query(api.admin.escalations.get, {
				eventId: escalationId,
			})
		).toMatchObject({ reportId: worry, review: "unreviewed" });
		await decide(root, worry, "dismiss");
		expect(
			await staff(root).query(api.admin.escalations.get, {
				eventId: escalationId,
			})
		).toMatchObject({ review: "unreviewed" });
	});

	it("still opens once the reporter, then the one reported, deleted their account", async () => {
		const { reportId, root, seeker, xolacer } = await withReport();
		await root.run((ctx) => drainReportsMade(ctx, seeker.profileId));
		expect((await get(root, reportId)).reporter).toEqual({ isDeleted: true });
		for (const who of [seeker, xolacer]) {
			await deleteAccounts(who);
		}
		expect(await get(root, reportId)).toMatchObject({
			about: { isDeleted: true },
			message: "gone",
			reporter: { isDeleted: true },
		});
		expect((await open(root, reportId)).copies).toMatchObject([
			{ items: [{ text: "Something cruel" }] },
		]);
		expect(await decide(root, reportId, "hide")).toMatchObject({
			changed: true,
		});
	});
});

describe("closing a report", () => {
	it("hides the message from both, and leaves nothing of it behind", async () => {
		const chat = await withReport();
		const { conversationId, itemId, reportId, root, seeker, xolacer } = chat;
		await seeker.t.mutation(api.chat.messages.react, {
			conversationId,
			emoji: "👍",
			itemId,
		});
		later(1000);
		const { itemId: quoting } = await xolacer.t.mutation(
			api.chat.messages.send,
			{ clientId: key(), conversationId, quoteOf: itemId, text: "As I said" }
		);
		const unread = async () =>
			(await seeker.t.query(api.chat.reads.badge, {})).unread;
		expect(await unread()).toBe(2);
		expect((await get(root, reportId)).message).toBe("shown");

		const at = Date.now();
		expect(await decide(root, reportId, "hide")).toEqual({
			action: "hide",
			at,
			changed: true,
		});

		expect((await get(root, reportId)).message).toBe("hidden");
		for (const who of [seeker, xolacer]) {
			const seen = await seenBy(who, chat);
			expect(seen.find((one) => one.itemId === itemId)).toMatchObject({
				removed: "hidden",
			});
			expect(seen.find((one) => one.itemId === quoting)).toMatchObject({
				quote: null,
			});
			const inbox = await who.t.query(api.chat.reads.inbox, {});
			expect(JSON.stringify([seen, inbox])).not.toContain("cruel");
		}
		expect(await unread()).toBe(1);
		expect(
			await root.run(async (ctx) => ({
				held: await ctx.db.query("chat_removed_text").collect(),
				item: await ctx.db.get("chat_items", itemId),
				reactions: await ctx.db.query("chat_reactions").collect(),
			}))
		).toMatchObject({
			held: [{ itemId, reason: "hidden" }],
			item: { hidden: { at, reportId } },
			reactions: [],
		});
	});

	it("says who closed it, how and when, and that its evidence goes 30 days on", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat, "Something cruel");
		for (const [action, status] of [
			["dismiss", "dismissed"],
			["hide", "actioned"],
		] as const) {
			const reportId = await reported(seeker, chat, itemId);
			const at = Date.now();
			await decide(root, reportId, action);
			expect(await get(root, reportId)).toMatchObject({
				action,
				resolvedAt: at,
				resolvedBy: STAFF,
				status,
			});
			expect(
				(await snapshotsIn(root)).find((one) => one.reportId === reportId)
			).toMatchObject({ purgeAfter: at + 30 * DAY });
			expect((await audited(root)).at(-1)).toMatchObject({
				action: `chat_report_${action}`,
				adminClerkUserId: STAFF,
				at,
				reportId,
			});
		}
		expect((await snapshotsIn(root)).length).toBe(2);
	});

	it("lets go of every copy, however many the check made", async () => {
		const { profileId, root } = await asNewUser(1);
		const reportId = await bare(root, profileId);
		for (let n = 0; n < 15; n += 1) {
			await root.run((ctx) =>
				ctx.db.insert("moderation_snapshots", {
					frozenAt: NOW,
					items: [],
					reportId,
				})
			);
		}
		await decide(root, reportId, "dismiss");
		const rest = (await allScheduledCalls(root)).filter(({ name }) =>
			name.endsWith("letGoOfRest")
		);
		expect(rest).toHaveLength(1);
		for (let run = 0; run < 2; run += 1) {
			await root.mutation(
				internal.chat.moderation.closing.letGoOfRest,
				rest[0]?.args as never
			);
		}
		expect(
			(await snapshotsIn(root)).filter(
				({ purgeAfter }) => purgeAfter !== NOW + 30 * DAY
			)
		).toEqual([]);
	});

	it("is done once: whoever comes second changes nothing and is told how it went", async () => {
		const { reportId, root, ...chat } = await withReport();
		const at = Date.now();
		await decide(root, reportId, "dismiss");
		later(HOUR);
		expect(
			await otherStaff(root).mutation(chatReports.decide, {
				action: "hide",
				reportId,
			})
		).toEqual({ action: "dismiss", at, changed: false });
		expect(await get(root, reportId)).toMatchObject({
			message: "shown",
			resolvedAt: at,
			resolvedBy: STAFF,
			status: "dismissed",
		});
		expect(await audited(root)).toHaveLength(1);
		expect(await seenBy(chat.seeker, { ...chat, root })).toMatchObject(
			expect.arrayContaining([
				expect.objectContaining({ fallbackText: "Something cruel" }),
			])
		);
	});

	it("is upheld with nothing changed where the message is gone already", async () => {
		const { conversationId, itemId, reportId, root, xolacer } =
			await withReport();
		await xolacer.t.mutation(api.chat.messages.remove, {
			conversationId,
			itemId,
		});
		const before = await root.run((ctx) => ctx.db.get("chat_items", itemId));
		expect((await get(root, reportId)).message).toBe("deleted");
		await decide(root, reportId, "hide");
		expect(await root.run((ctx) => ctx.db.get("chat_items", itemId))).toEqual(
			before
		);
		expect(await get(root, reportId)).toMatchObject({
			message: "deleted",
			status: "actioned",
		});
	});

	it("hides in a chat that ended", async () => {
		const chat = await withReport();
		const { conversationId, itemId, reportId, root, seeker, xolacer } = chat;
		await xolacer.t.mutation(api.xolacers.lifecycle.end, { conversationId });
		await decide(root, reportId, "hide");
		expect(
			(await seenBy(seeker, chat)).find((one) => one.itemId === itemId)
		).toMatchObject({ removed: "hidden" });
	});

	it("has nothing to hide on a report of a person, which stays open", async () => {
		const chat = await openChat();
		const { root, seeker } = chat;
		const reportId = await reported(seeker, chat);
		expect((await get(root, reportId)).message).toBeUndefined();
		await expectCode(() => decide(root, reportId, "hide"), "nothing_to_hide");
		expect(await get(root, reportId)).toMatchObject({ status: "open" });
		await decide(root, reportId, "dismiss");
		expect(await get(root, reportId)).toMatchObject({ status: "dismissed" });
	});

	it("leaves the other reports of the same message open, a safety worry above all", async () => {
		const { itemId, reportId, ...chat } = await withReport();
		const { root, seeker } = chat;
		const worry = await reported(seeker, chat, itemId, {
			reason: "safety_concern",
		});
		await decide(root, reportId, "hide");
		expect(await get(root, worry)).toMatchObject({
			message: "hidden",
			status: "open",
		});
		expect((await get(root, worry)).sameMessage).toEqual([]);
	});

	it("tells the one it is about nothing of the report", async () => {
		const { reportId, ...chat } = await withReport();
		const { root, xolacer } = chat;
		const all = async () => [
			await seenBy(xolacer, chat),
			await xolacer.t.query(api.chat.reads.badge, {}),
			await xolacer.t.query(api.chat.reads.inbox, {}),
		];
		const before = await all();
		const jobs = (await allScheduledCalls(root)).length;
		await open(root, reportId);
		await staff(root).mutation(chatReports.addNote, { reportId, text: "Hm" });
		await decide(root, reportId, "dismiss");
		expect(await all()).toEqual(before);
		expect(await allScheduledCalls(root)).toHaveLength(jobs);
	});
});

describe("staff notes", () => {
	it("say who wrote them and when, on a closed report too", async () => {
		const { reportId, root } = await withReport();
		const at = Date.now();
		await staff(root).mutation(chatReports.addNote, {
			reportId,
			text: "  Second time this week. \n",
		});
		await decide(root, reportId, "dismiss");
		later(HOUR);
		await otherStaff(root).mutation(chatReports.addNote, {
			reportId,
			text: "And again.",
		});
		expect((await get(root, reportId)).notes).toEqual([
			{
				_id: expect.any(String),
				at,
				by: STAFF,
				text: "Second time this week.",
			},
			{
				_id: expect.any(String),
				at: at + HOUR,
				by: OTHER_STAFF,
				text: "And again.",
			},
		]);
		const rows = (await audited(root)).filter(
			({ action }) => action === "chat_report_noted"
		);
		expect(rows).toHaveLength(2);
		expect(JSON.stringify(rows)).not.toContain("again");
	});

	it("say something, in 2,000 characters at most", async () => {
		const { reportId, root } = await withReport();
		const add = (text: string) =>
			staff(root).mutation(chatReports.addNote, { reportId, text });
		await expectCode(() => add(" \n\u200B"), "empty");
		await expectCode(() => add("a".repeat(2001)), "too_long");
		await add("a".repeat(2000));
		expect((await get(root, reportId)).notes).toHaveLength(1);
	});
});

describe("a paused Xolacer", () => {
	async function paused() {
		const first = await openChat();
		const { root, xolacer } = first;
		const chats = [first];
		for (const n of [11, 12]) {
			const seeker = await asNewUser(n, root);
			await seeker.t.mutation(api.age.declarations.declare, {
				dateOfBirth: "1990-05-01",
				platform: "ios",
				promptVersion: "xolacer_chat.v1",
				surface: "xolacer_chat",
			});
			chats.push(await openChat({ seeker, xolacer }));
		}
		const [one, two, three] = chats as [Chat, Chat, Chat];
		const reportId = await reported(one.seeker, one);
		await reported(two.seeker, two);
		return { one, reportId, root, three, two };
	}

	it("stays paused when a report is dismissed, until staff lift it", async () => {
		const { reportId, root } = await paused();
		const since = (await get(root, reportId)).pausedAt;
		expect(since).toBe(Date.now());
		await decide(root, reportId, "dismiss");
		expect((await get(root, reportId)).pausedAt).toBe(since);

		await staff(root).mutation(chatReports.liftPause, { reportId });
		await staff(root).mutation(chatReports.liftPause, { reportId });
		expect((await get(root, reportId)).pausedAt).toBeUndefined();
		expect(
			(await audited(root)).filter(
				({ action }) => action === "chat_pause_lifted"
			)
		).toEqual([expect.objectContaining({ adminClerkUserId: STAFF, reportId })]);
	});

	it("isn't paused again by the reports there were, but is by two seekers after", async () => {
		const { one, reportId, root, three } = await paused();
		later(1000);
		await staff(root).mutation(chatReports.liftPause, { reportId });
		later(1000);
		await reported(three.seeker, three);
		expect((await get(root, reportId)).pausedAt).toBeUndefined();
		later(1000);
		// In the very words of the one they made before, which is still open.
		await reported(one.seeker, one);
		expect((await get(root, reportId)).pausedAt).toBe(Date.now());
		// But the same again after the lift is the one report.
		const reports = () =>
			root.run((ctx) => ctx.db.query("moderation_reports").collect());
		expect(await reports()).toHaveLength(4);
		await expect(reported(one.seeker, one)).rejects.toThrow(
			"No report was made"
		);
	});
});
