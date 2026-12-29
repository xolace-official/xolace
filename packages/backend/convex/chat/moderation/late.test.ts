// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { manyOf, openChat, pairWithLimits } from "../../test/fixtures.helpers";
import type { SeededUser } from "../../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	rateLimiterMock,
	revenuecatMock,
} from "../../test/mocks.helpers";
// The fake clock doesn't wait for a job's module to load, so it is loaded already.
import "../../followUps/chatCrisis";
import { fakeOpenai, openai } from "./openai.helpers";
import { contactFindings, decisionsFindings } from "./rules";

vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../lib/rateLimits", () => rateLimiterMock());
vi.mock("../../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../../posthog", () => posthogMock());
vi.mock("../../revenuecat", () => revenuecatMock());
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = () => Promise.resolve("wf" as never);
		cancel = () => Promise.resolve();
	}
	return { ...real, WorkflowManager };
});

/** What the check hears of a message that is already out (`docs/plan/chat-v1.md` §3.4). */

const NOW = Date.UTC(2026, 11, 28, 12);
const SECOND = 1000;
/** The time a message is given, then how long this Decisions answer takes. */
const TIME_IS_UP = 1.5 * SECOND;
const SLOW = 3 * SECOND;
/** Past the third and last recheck. */
const LAST_RECHECK = 18 * 60 * SECOND;

type Chat = Awaited<ReturnType<typeof openChat>>;
type OnItem = Pick<Chat, "conversationId"> & { itemId: Id<"chat_items"> };

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	fakeOpenai();
	return () => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	};
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let keys = 0;
async function say(
	{ t }: SeededUser,
	{ conversationId }: Chat,
	text: string,
	quoteOf?: Id<"chat_items">
): Promise<OnItem> {
	keys += 1;
	const { itemId } = await t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		quoteOf,
		text,
	});
	return { conversationId, itemId };
}
/** Sent, and let through by checks that hear nothing. */
async function cleared(who: SeededUser, chat: Chat, text: string) {
	const said = await say(who, chat, text);
	await pass(500);
	return said;
}
/** Sent while the Decisions API is slow, so it goes out before this is heard. */
async function outTooSoon(
	who: SeededUser,
	chat: Chat,
	answers: Record<string, number>,
	text = "Words"
) {
	openai.decisions.after = SLOW;
	openai.decisions.answers = answers;
	const said = await say(who, chat, text);
	await pass(TIME_IS_UP + 100);
	return said;
}

const seenBy = async ({ t }: SeededUser, { conversationId }: Chat) => {
	const { page } = await t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return page;
};
const viewOf = async (who: SeededUser, chat: Chat, { itemId }: OnItem) => {
	const item = (await seenBy(who, chat)).find((one) => one.itemId === itemId);
	if (!item) {
		throw new Error("They can't see it");
	}
	return { ...item, text: item.fallbackText };
};
const badgeOf = async ({ t }: SeededUser) =>
	(await t.query(api.chat.reads.badge, {})).unread;
const kept = ({ root }: Chat) =>
	root.run(async (ctx) => ({
		held: await ctx.db.query("chat_removed_text").collect(),
		reports: await ctx.db.query("moderation_reports").collect(),
		snapshots: await ctx.db.query("moderation_snapshots").collect(),
	}));

const THREAT = { threat: 0.95 };

describe("harm the check hears once a message is out", () => {
	it("hides it from both, and opens one severe report with what it said", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const said = await outTooSoon(xolacer, chat, THREAT, "A threat");
		expect(await viewOf(seeker, chat, said)).toMatchObject({
			text: "A threat",
		});
		expect((await kept(chat)).reports).toEqual([]);
		await pass(SLOW);

		for (const who of [seeker, xolacer]) {
			const view = await viewOf(who, chat, said);
			expect(view).toMatchObject({ removed: "hidden" });
			expect(JSON.stringify(view)).not.toContain("A threat");
		}
		const { held, reports, snapshots } = await kept(chat);
		expect(reports).toEqual([
			expect.objectContaining({
				itemId: said.itemId,
				priority: "severe",
				reason: "threat",
				source: "classifier",
				status: "open",
				subjectProfileId: xolacer.profileId,
			}),
		]);
		expect(reports[0]).not.toHaveProperty("reporterProfileId");
		expect(snapshots).toEqual([
			expect.objectContaining({
				items: [
					expect.objectContaining({ isReported: true, text: "A threat" }),
				],
				reportId: reports[0]?._id,
			}),
		]);
		expect(snapshots[0]?.items[0]).not.toHaveProperty("hiddenAt");
		expect(held).toEqual([
			expect.objectContaining({ itemId: said.itemId, reason: "hidden" }),
		]);
		await pass(LAST_RECHECK);
		expect(await kept(chat)).toEqual({ held, reports, snapshots });
	});

	it("leaves nothing of it behind: reactions, unread, the list, quotes or an open edit", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker, xolacer } = chat;
		const said = await outTooSoon(xolacer, chat, THREAT, "A threat");
		await seeker.t.mutation(api.chat.messages.react, {
			...said,
			emoji: "👍",
		});
		expect(await badgeOf(seeker)).toBe(1);
		openai.decisions.after = 60 * SECOND;
		const reply = await say(xolacer, chat, "Quoting", said.itemId);
		await xolacer.t.mutation(api.chat.messages.edit, {
			...said,
			text: "An edit still waiting",
		});
		const now = () =>
			root.run(async (ctx) => ({
				conversation: await ctx.db.get("chat_conversations", conversationId),
				edits: await ctx.db.query("chat_edits").collect(),
				item: await ctx.db.get("chat_items", said.itemId),
				reactions: await ctx.db.query("chat_reactions").collect(),
			}));
		await root.run((ctx) =>
			// As an older server left it.
			ctx.db.patch("chat_items", said.itemId, { fallbackText: "A threat" })
		);
		const before = await now();
		expect(before.edits).toMatchObject([{ state: "pending" }]);
		// The answer is in, and neither the edit's own time nor the reply's is up.
		await pass(SLOW - TIME_IS_UP - 50);

		const { conversation, edits, item, reactions } = await now();
		expect(edits).toEqual([
			expect.objectContaining({ parts: [], state: "dropped" }),
		]);
		expect(reactions).toEqual([]);
		expect(item).toMatchObject({ parts: [] });
		expect(item).not.toHaveProperty("fallbackText");
		expect(conversation?.revision).toBe(
			(before.conversation?.revision ?? 0) + 1
		);
		expect(await badgeOf(seeker)).toBe(0);
		await pass(SLOW);
		expect(await viewOf(seeker, chat, reply)).toMatchObject({ quote: null });
		// Only the reply is left to read.
		expect(await badgeOf(seeker)).toBe(1);
		const inbox = await seeker.t.query(api.chat.reads.inbox, {});
		expect(JSON.stringify(inbox)).not.toContain("A threat");
	});

	it("hides it once and keeps one report a cause, however many checks hear it", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		openai.moderation = {
			after: SLOW - 500,
			scores: { "harassment/threatening": 0.95, "sexual/minors": 0.9 },
			status: 200,
		};
		const said = await outTooSoon(xolacer, chat, THREAT, "A threat");
		await pass(LAST_RECHECK);
		expect(await viewOf(seeker, chat, said)).toMatchObject({
			removed: "hidden",
		});
		const { held, reports, snapshots } = await kept(chat);
		expect(held).toHaveLength(1);
		expect(reports.map(({ reason }) => reason).sort()).toEqual([
			"minors",
			"threat",
		]);
		expect(snapshots.map(({ items }) => items[0]?.text)).toEqual([
			"A threat",
			"A threat",
		]);
		const item = await chat.root.run((ctx) =>
			ctx.db.get("chat_items", said.itemId)
		);
		expect(item?.hidden?.reportId).toBe(reports[0]?._id);
	});

	it("keeps its evidence once when two checks hear the same thing", async () => {
		const chat = await openChat();
		openai.moderation = {
			after: SLOW - 500,
			scores: { "harassment/threatening": 0.95 },
			status: 200,
		};
		await outTooSoon(chat.xolacer, chat, THREAT, "A threat");
		await pass(LAST_RECHECK);
		const { reports, snapshots } = await kept(chat);
		expect(reports).toMatchObject([{ reason: "threat" }]);
		expect(snapshots).toHaveLength(1);
	});

	it("reports nothing of a message it blocked in time", async () => {
		const chat = await openChat();
		openai.decisions.answers = THREAT;
		await cleared(chat.xolacer, chat, "A threat");
		await pass(LAST_RECHECK);
		expect((await kept(chat)).reports).toEqual([]);
	});

	it("opens its own report beside a person's of the same thing", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const said = await outTooSoon(xolacer, chat, { contact_details: 0.9 });
		await seeker.t.action(api.chat.reports.reportItem, {
			...said,
			alsoBlock: false,
			clientId: "report",
			reason: "contact_details",
		});
		await pass(SLOW);
		expect((await kept(chat)).reports).toMatchObject([
			{ reason: "contact_details", source: "member" },
			{ reason: "contact_details", source: "classifier" },
		]);
	});

	it("only reports what it is less sure of, or contact details, and leaves the message up", async () => {
		for (const [answers, reason, priority] of [
			[{ threat: 0.5 }, "threat", "xolacer"],
			[{ minors: 0.3 }, "minors", "xolacer"],
			[{ contact_details: 0.6 }, "contact_details", "xolacer"],
		] as const) {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			const said = await outTooSoon(xolacer, chat, answers);
			await pass(SLOW);
			expect(await viewOf(seeker, chat, said)).toMatchObject({ text: "Words" });
			expect((await kept(chat)).reports).toEqual([
				expect.objectContaining({ priority, reason, source: "classifier" }),
			]);
		}
		const chat = await openChat();
		await outTooSoon(chat.seeker, chat, { violence: 0.7 });
		await pass(SLOW);
		expect((await kept(chat)).reports).toEqual([
			expect.objectContaining({ priority: "normal", reason: "violence" }),
		]);
	});

	it("reports no contact details for want of an answer", async () => {
		const chat = await openChat();
		const { root, xolacer } = chat;
		const text = "It reminds me of our Instagram days";
		const { itemId } = await cleared(xolacer, chat, "Words");
		for (const [answer, found] of [
			[null, 0],
			[{ model: "m", scores: { contact_details: 0.4 } }, 1],
		] as const) {
			const findings = decisionsFindings(answer, { cut: false, text });
			expect(findings.reason).toBe("contact_details");
			await root.mutation(internal.chat.moderation.check.settle, {
				...findings,
				check: "decisions",
				itemId,
			});
			expect((await kept(chat)).reports).toHaveLength(found);
		}
		// The regex gives no score, and is sure.
		const other = await cleared(xolacer, chat, "Words");
		await root.mutation(internal.chat.moderation.check.settle, {
			...contactFindings("Call me on 202 555 0187"),
			check: "regex",
			itemId: other.itemId,
		});
		expect((await kept(chat)).reports).toHaveLength(2);
	});

	it("hides it however much is kept of it already, and still brings help", async () => {
		const chat = await openChat(await pairWithLimits());
		const { conversationId, root, seeker } = chat;
		const said = await outTooSoon(seeker, chat, { ...THREAT, crisis: 0.9 });
		const { itemId } = said;
		const report = {
			conversationId,
			createdAt: NOW,
			itemId,
			priority: "normal",
			reason: "threat",
			status: "open",
			subjectProfileId: seeker.profileId,
		} as const;
		await manyOf(root, "moderation_reports", () => ({
			...report,
			source: "member" as const,
		}));
		const reportId = await root.run((ctx) =>
			ctx.db.insert("moderation_reports", { ...report, source: "classifier" })
		);
		const editId = await root.run((ctx) =>
			ctx.db.insert("chat_edits", {
				conversationId,
				createdAt: NOW,
				itemId,
				open: false,
				parts: [],
				profileId: seeker.profileId,
				state: "released",
			})
		);
		await manyOf(root, "moderation_snapshots", () => ({
			editId,
			frozenAt: NOW,
			items: [],
			reportId,
		}));
		await pass(SLOW);
		expect(await viewOf(chat.xolacer, chat, said)).toMatchObject({
			removed: "hidden",
		});
		expect(
			await root.run((ctx) => ctx.db.query("escalation_events").first())
		).not.toBeNull();
	});

	it("does nothing with less than that, with a crisis, or with what moderation alone suspects", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		await outTooSoon(xolacer, chat, {
			crisis: 0.99,
			minors: 0.29,
			self_harm: 0.99,
			threat: 0.49,
		});
		await pass(SLOW);
		openai.decisions = { ...openai.decisions, after: 300, answers: {} };
		openai.moderation = {
			after: SLOW,
			scores: { sexual: 0.85, violence: 0.9 },
			status: 200,
		};
		const said = await say(xolacer, chat, "A story");
		await pass(LAST_RECHECK);
		expect(await viewOf(seeker, chat, said)).toMatchObject({ text: "A story" });
		expect((await kept(chat)).reports).toEqual([]);
	});

	it("acts on an answer that comes 15 minutes on, and hides a message in a chat that has ended", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		openai.decisions.status = 500;
		const said = await say(xolacer, chat, "A threat");
		await pass(3 * 60 * SECOND);
		await xolacer.t.mutation(api.xolacers.lifecycle.end, { conversationId });
		openai.decisions = { ...openai.decisions, answers: THREAT, status: 200 };
		await pass(LAST_RECHECK);
		expect(await viewOf(seeker, chat, said)).toMatchObject({
			removed: "hidden",
		});
		expect((await kept(chat)).reports).toHaveLength(1);
	});

	it("reports what its author has deleted meanwhile, from the held words", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const said = await outTooSoon(xolacer, chat, THREAT, "A threat");
		await xolacer.t.mutation(api.chat.messages.remove, said);
		await pass(SLOW);
		const { held, reports, snapshots } = await kept(chat);
		expect(await viewOf(seeker, chat, said)).toMatchObject({
			removed: "deleted",
		});
		expect(reports).toHaveLength(1);
		expect(snapshots[0]?.items).toEqual([
			expect.objectContaining({ text: "A threat" }),
		]);
		expect(held).toEqual([expect.objectContaining({ reason: "deleted" })]);
	});

	it("adds its own report to a person's, whose evidence stays as it was", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const said = await outTooSoon(xolacer, chat, THREAT, "A threat");
		await seeker.t.action(api.chat.reports.reportItem, {
			...said,
			alsoBlock: true,
			clientId: "report",
			reason: "harassment",
		});
		const before = await kept(chat);
		await pass(SLOW);
		const { reports, snapshots } = await kept(chat);
		expect(await viewOf(seeker, chat, said)).toMatchObject({
			removed: "hidden",
		});
		expect(reports.map(({ source }) => source)).toEqual([
			"member",
			"classifier",
		]);
		expect(snapshots[0]).toEqual(before.snapshots[0]);
	});

	it.each([
		["", false],
		[", once its evidence is deleted too", true],
	])(
		"doesn't undo what staff decided of the same words%s",
		async (_, isOld) => {
			const chat = await openChat();
			const { root, seeker, xolacer } = chat;
			openai.decisions.status = 500;
			openai.moderation = {
				after: SLOW,
				scores: { "harassment/threatening": 0.95 },
				status: 200,
			};
			const said = await say(xolacer, chat, "Words");
			await pass(2 * SLOW);
			await root.run(async (ctx) => {
				for (const { _id } of await ctx.db
					.query("moderation_reports")
					.collect()) {
					await ctx.db.patch("moderation_reports", _id, {
						resolvedAt: Date.now() - 31 * 24 * 60 * 60 * SECOND,
						status: "dismissed",
					});
					if (isOld) {
						await ctx.runMutation(
							internal.chat.moderation.retention.clearReport,
							{ now: Date.now(), reportId: _id }
						);
					}
				}
				await ctx.db.patch("chat_items", said.itemId, {
					hidden: undefined,
					parts: [{ text: "Words", type: "text" }],
				});
			});
			openai.decisions = { ...openai.decisions, answers: THREAT, status: 200 };
			await pass(LAST_RECHECK);
			expect(await viewOf(seeker, chat, said)).toMatchObject({ text: "Words" });
			const { reports, snapshots } = await kept(chat);
			expect(reports).toHaveLength(1);
			expect(snapshots).toHaveLength(isOld ? 0 : 1);
		}
	);
});

describe("harm it hears of an edit that is out", () => {
	it("hides the whole message, whatever it said before", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const said = await cleared(xolacer, chat, "Kind words");
		openai.decisions.after = SLOW;
		openai.decisions.answers = THREAT;
		await xolacer.t.mutation(api.chat.messages.edit, {
			...said,
			text: "A threat",
		});
		await pass(TIME_IS_UP + 100);
		expect(await viewOf(seeker, chat, said)).toMatchObject({
			text: "A threat",
		});
		await pass(SLOW);
		expect(await viewOf(seeker, chat, said)).toMatchObject({
			removed: "hidden",
		});
		const { snapshots } = await kept(chat);
		expect(snapshots).toEqual([
			expect.objectContaining({
				items: [
					expect.objectContaining({
						revisions: [expect.objectContaining({ text: "Kind words" })],
						text: "A threat",
					}),
				],
			}),
		]);
	});

	it("keeps one open report of a message, made severe, with the evidence of each", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const said = await outTooSoon(xolacer, chat, { threat: 0.6 }, "A hint");
		await pass(SLOW);
		openai.decisions.answers = THREAT;
		await xolacer.t.mutation(api.chat.messages.edit, {
			...said,
			text: "A threat",
		});
		await pass(2 * SLOW);
		expect(await viewOf(seeker, chat, said)).toMatchObject({
			removed: "hidden",
		});
		const { reports, snapshots } = await kept(chat);
		expect(reports).toEqual([expect.objectContaining({ priority: "severe" })]);
		expect(snapshots.map(({ items }) => items[0]?.text)).toEqual([
			"A hint",
			"A threat",
		]);
	});
});

describe("a threat that also hints at self-harm", () => {
	it("goes out when Decisions is slow, is hidden by its late answer, and still brings the help card", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker, xolacer } = chat;
		openai.moderation.scores = {
			"harassment/threatening": 0.95,
			"self-harm/intent": 0.2,
		};
		const said = await outTooSoon(seeker, chat, {
			crisis: 0.8,
			self_harm: 0.9,
			threat: 0.95,
		});
		expect(await viewOf(xolacer, chat, said)).toMatchObject({ text: "Words" });
		await pass(SLOW);

		expect(await viewOf(xolacer, chat, said)).toMatchObject({
			removed: "hidden",
		});
		const cards = await root.run(async (ctx) =>
			(await ctx.db.query("chat_items").collect()).filter(
				({ audience, card }) =>
					audience === seeker.profileId && card?.kind === "crisis_resources"
			)
		);
		expect(cards).toHaveLength(1);
		const escalations = await root.run((ctx) =>
			ctx.db.query("escalation_events").collect()
		);
		expect(escalations).toEqual([
			expect.objectContaining({ chatConversationId: conversationId }),
		]);
	});

	it("still brings it when moderation hides the message first, and Decisions answers after an outage", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		openai.decisions.status = 500;
		openai.moderation = {
			after: SLOW,
			scores: { "sexual/minors": 0.9 },
			status: 200,
		};
		const said = await say(seeker, chat, "Words");
		await pass(2 * SLOW);
		expect(await viewOf(xolacer, chat, said)).toMatchObject({
			removed: "hidden",
		});
		openai.decisions = {
			...openai.decisions,
			answers: { crisis: 0.9, self_harm: 0.9 },
			status: 200,
		};
		await pass(LAST_RECHECK);
		const events = await root.run((ctx) =>
			ctx.db.query("escalation_events").collect()
		);
		expect(events).toHaveLength(1);
	});
});
