// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { drainReportsMade } from "../chat/moderation/reports";
import {
	allScheduledCalls,
	becomeXolacer,
	expectCode,
	openChat,
} from "../test/fixtures.helpers";
import {
	asAdmin,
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
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock());

/** What staff stop a chat or a person with (`docs/plan/chat-v1.md` §5.5). */

const NOW = Date.UTC(2026, 11, 28, 12);
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const STAFF = makeIdentity(9).subject;
const { chatReports, chatSanctions } = api.admin;

type Chat = Awaited<ReturnType<typeof openChat>>;
type Report = Doc<"moderation_reports">;
type Decision = Omit<(typeof chatReports.decide)["_args"], "reportId">;

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
let keys = 0;
const key = () => {
	keys += 1;
	return `key-${keys}`;
};
const staff = ({ root }: Pick<Chat, "root">) => asAdmin(9, root);

const send = async (
	{ t }: SeededUser,
	{ conversationId }: Chat,
	text = "Something cruel"
) => {
	later(1000);
	const { itemId } = await t.mutation(api.chat.messages.send, {
		clientId: key(),
		conversationId,
		text,
	});
	return itemId;
};

/** A report of the Xolacer by the seeker: of a new message of theirs, unless it says otherwise. */
async function reported(chat: Chat, more: Partial<Report> = {}) {
	const { conversationId, root, seeker, xolacer } = chat;
	const itemId = "itemId" in more ? undefined : await send(xolacer, chat);
	return root.run((ctx) =>
		ctx.db.insert("moderation_reports", {
			conversationId,
			createdAt: Date.now(),
			itemId,
			priority: "xolacer",
			reason: "harassment",
			reporterProfileId: seeker.profileId,
			source: "member",
			status: "open",
			subjectProfileId: xolacer.profileId,
			...more,
		})
	);
}
async function withReport(more: Partial<Report> = {}) {
	const chat = await openChat();
	return { ...chat, reportId: await reported(chat, more) };
}

const decide = (
	chat: Pick<Chat, "root">,
	reportId: string,
	decision: Decision
) => staff(chat).mutation(chatReports.decide, { ...decision, reportId });
const acts = async (chat: Pick<Chat, "root">, reportId: string) =>
	(await staff(chat).query(chatReports.get, { reportId }))?.acts;
const restrictions = ({ root }: Pick<Chat, "root">) =>
	root.run((ctx) => ctx.db.query("moderation_restrictions").collect());
const audited = async ({ root }: Pick<Chat, "root">) =>
	(await root.run((ctx) => ctx.db.query("admin_audit_log").collect())).map(
		({ action }) => action
	);
const composerOf = async ({ t }: SeededUser, { conversationId }: Chat) =>
	(await t.query(api.chat.reads.thread, { conversationId }))?.composer;
const cardsFor = async ({ t }: SeededUser, { conversationId }: Chat) =>
	(
		await t.query(api.chat.reads.items, {
			conversationId,
			paginationOpts: { cursor: null, numItems: 50 },
		})
	).page.flatMap(({ card }) => card ?? []);
const rowOf = async ({ t }: SeededUser) =>
	(await t.query(api.chat.reads.inbox, {}))[0];
const active = async (chat: Pick<Chat, "root">, numItems = 10) =>
	(
		await staff(chat).query(chatSanctions.listRestrictions, {
			now: Date.now(),
			paginationOpts: { cursor: null, numItems },
		})
	).page;

describe("a warning", () => {
	it("is a card for one person, with a dot, and changes nothing else for either", async () => {
		const chat = await withReport();
		const { reportId, seeker, xolacer } = chat;
		expect(await decide(chat, reportId, { action: "warn" })).toMatchObject({
			changed: true,
		});
		expect(await cardsFor(xolacer, chat)).toEqual([
			{ canGoOn: true, kind: "warning" },
		]);
		expect(
			(await cardsFor(seeker, chat)).map(({ kind }) => kind)
		).not.toContain("warning");
		expect(await rowOf(xolacer)).toMatchObject({
			markedUnread: true,
			unread: 0,
		});
		expect(await composerOf(xolacer, chat)).toEqual({ state: "can_send" });
		expect(await restrictions(chat)).toEqual([]);
		expect(await audited(chat)).toEqual(["chat_report_warn"]);
	});

	it("isn't offered where it wouldn't reach them, and is refused there", async () => {
		const chat = await openChat();
		const none = await reported(chat, {
			conversationId: undefined,
			itemId: undefined,
		});
		expect(await acts(chat, none)).toMatchObject({ warning: "no_chat" });
		const gone = await reported(chat);
		await chat.seeker.t.mutation(api.xolacers.lifecycle.block, {
			conversationId: chat.conversationId,
		});
		expect(await acts(chat, gone)).toMatchObject({ warning: "not_theirs" });
		for (const reportId of [none, gone]) {
			await expectCode(
				() => decide(chat, reportId, { action: "warn" }),
				"not_offered"
			);
		}
	});
});

describe("a restriction", () => {
	it.each([
		["day", DAY],
		["week", 7 * DAY],
		["month", 30 * DAY],
	] as const)(
		"of a %s stops them sending, ends by itself, and is on the report as a strike",
		async (length, ms) => {
			const chat = await withReport();
			const { reportId, seeker, xolacer } = chat;
			const until = Date.now() + ms;
			expect(
				await decide(chat, reportId, { action: "restrict", length })
			).toMatchObject({ restrictedUntil: until });
			expect(await composerOf(xolacer, chat)).toMatchObject({
				state: "restricted",
				until,
			});
			expect(await composerOf(seeker, chat)).toEqual({ state: "can_send" });
			await expectCode(() => send(xolacer, chat), "restricted");
			expect(await restrictions(chat)).toMatchObject([
				{ by: "staff", byClerkUserId: STAFF, kind: "restrict", reportId },
			]);
			vi.setSystemTime(until);
			expect(await composerOf(xolacer, chat)).toEqual({ state: "can_send" });
			await send(xolacer, chat);
		}
	);

	it("tells the screens they have open once it is over, and nobody before", async () => {
		const chat = await withReport();
		const until = Date.now() + DAY;
		await decide(chat, chat.reportId, { action: "restrict", length: "day" });
		const [row] = await restrictions(chat);
		const restrictionId = row?._id as Id<"moderation_restrictions">;
		const jobs = await chat.root.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect()
		);
		expect(jobs.filter(({ name }) => name.includes("restrictionOver"))).toEqual(
			[
				expect.objectContaining({
					args: [{ restrictionId }],
					scheduledTime: until,
				}),
			]
		);
		const mark = () =>
			chat.root.mutation(internal.chat.moderation.restrictionOver.mark, {
				restrictionId,
			});
		vi.setSystemTime(until - 1);
		await mark();
		expect(await restrictions(chat)).toEqual([row]);
		vi.setSystemTime(until);
		await mark();
		expect(await restrictions(chat)).toEqual([{ ...row, overAt: until }]);
		// An account deleted since took it along.
		await chat.root.run((ctx) =>
			ctx.db.delete("moderation_restrictions", restrictionId)
		);
		await mark();
	});

	it("keeps on its report how long it was, once another takes its place", async () => {
		const chat = await withReport();
		const { reportId } = chat;
		await decide(chat, reportId, { action: "restrict", length: "day" });
		later(HOUR);
		await decide(chat, await reported(chat, { itemId: undefined }), {
			action: "restrict",
			length: "month",
		});
		expect(
			await staff(chat).query(chatReports.get, { reportId })
		).toMatchObject({ action: "restrict", length: "day" });
	});

	it("needs a length, and one that ends after the one running, whose place it takes", async () => {
		const chat = await withReport();
		await expectCode(
			() => decide(chat, chat.reportId, { action: "restrict" }),
			"not_offered"
		);
		await decide(chat, chat.reportId, { action: "restrict", length: "week" });
		const again = await reported(chat, { itemId: undefined });
		await expectCode(
			() => decide(chat, again, { action: "restrict", length: "day" }),
			"too_short"
		);
		expect(await restrictions(chat)).toHaveLength(1);
		await decide(chat, again, { action: "restrict", length: "month" });
		const [first, second] = await active(chat);
		expect(first).toMatchObject({ reportId: again });
		expect(second).toBeUndefined();
		// Lifting the one left lets them send at once.
		await staff(chat).mutation(chatSanctions.lift, {
			restrictionId: first?._id as Id<"moderation_restrictions">,
		});
		expect(await composerOf(chat.xolacer, chat)).toEqual({ state: "can_send" });
	});
});

describe("with a warning, a restriction or a ban", () => {
	it.each([
		{ action: "warn" },
		{ action: "restrict", length: "day" },
		{ action: "ban" },
	] as const)(
		"$action takes the message down too when staff say so, in one row of the log",
		async (decision) => {
			for (const alsoHide of [true, false]) {
				const chat = await withReport();
				await decide(chat, chat.reportId, { ...decision, alsoHide });
				const report = await staff(chat).query(chatReports.get, {
					reportId: chat.reportId,
				});
				expect(report).toMatchObject({
					message: alsoHide ? "hidden" : "shown",
					status: "actioned",
				});
				expect(report?.alsoHid).toBe(alsoHide || undefined);
				expect(await audited(chat)).toEqual([`chat_report_${decision.action}`]);
			}
		}
	);

	it("hides nothing that is gone already, and doesn't say that it did", async () => {
		const chat = await openChat();
		const itemId = await send(chat.xolacer, chat);
		const reportId = await reported(chat, { itemId });
		await chat.xolacer.t.mutation(api.chat.messages.remove, {
			conversationId: chat.conversationId,
			itemId,
		});
		await decide(chat, reportId, { action: "warn", alsoHide: true });
		const report = await staff(chat).query(chatReports.get, { reportId });
		expect(report).toMatchObject({ action: "warn", message: "deleted" });
		expect(report).not.toHaveProperty("alsoHid");
	});

	it.each(["dismiss", "uphold", "hide"] as const)(
		"only: with %s it is refused, and the message and the report stay",
		async (action) => {
			const chat = await withReport();
			const { reportId } = chat;
			await expectCode(
				() => decide(chat, reportId, { action, alsoHide: true }),
				"not_offered"
			);
			expect(
				await staff(chat).query(chatReports.get, { reportId })
			).toMatchObject({ message: "shown", status: "open" });
			await decide(chat, reportId, { action, alsoHide: false });
		}
	);
});

describe("someone nothing can be done about", () => {
	it.each([
		["worry", (chat: Chat) => reported(chat, { reason: "safety_concern" })],
		[
			"deleted",
			async (chat: Chat) => {
				const reportId = await reported(chat);
				await chat.root.run((ctx) =>
					ctx.db.patch("users", chat.xolacer.userId, {
						accountStatus: "deleted",
					})
				);
				return reportId;
			},
		],
		[
			"banned",
			async (chat: Chat) => {
				await decide(chat, await reported(chat), { action: "ban" });
				return reported(chat, { itemId: undefined });
			},
		],
	] as const)("%s: only its closing is left", async (person, make) => {
		const chat = await openChat();
		const latestItemId = await send(chat.seeker, chat);
		const reportId = await make(chat);
		// One more upheld, or the next would bring nothing anyway. A ban counts afresh.
		later(HOUR);
		await decide(
			chat,
			await reported(chat, { itemId: undefined, latestItemId }),
			{ action: "uphold" }
		);
		const before = await restrictions(chat);
		expect(await acts(chat, reportId)).toMatchObject({
			person,
			restrictsToo: false,
		});
		for (const decision of [
			{ action: "warn" },
			{ action: "restrict", length: "day" },
			{ action: "ban" },
		] as const) {
			await expectCode(() => decide(chat, reportId, decision), "not_offered");
		}
		await decide(chat, reportId, { action: "uphold" });
		expect(await restrictions(chat)).toEqual(before);
	});
});

describe("a second report upheld within 90 days", () => {
	const uphold = (chat: Chat, reportId: string) =>
		decide(chat, reportId, { action: "uphold" });

	it("restricts them for 7 days by itself, which staff are told before and after", async () => {
		const chat = await openChat();
		const first = await reported(chat);
		const second = await reported(chat);
		expect(await acts(chat, first)).toMatchObject({ restrictsToo: false });
		expect(await uphold(chat, first)).not.toHaveProperty("restrictedUntil");
		expect(await acts(chat, second)).toMatchObject({ restrictsToo: true });
		const until = Date.now() + 7 * DAY;
		expect(await uphold(chat, second)).toMatchObject({
			restrictedUntil: until,
		});
		const [auto, ...more] = await restrictions(chat);
		expect(more).toEqual([]);
		expect(auto).toMatchObject({ by: "auto", reportId: second, until });
		expect(auto?.byClerkUserId).toBeUndefined();
	});

	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		["more than 90 days after", async () => later(90 * DAY)],
		[
			"after one dismissed",
			(chat) =>
				chat.root.run(async (ctx) => {
					const [one] = await ctx.db.query("moderation_reports").collect();
					await ctx.db.patch("moderation_reports", one._id, {
						status: "dismissed",
					});
				}),
		],
		[
			"after a worry about their safety",
			(chat) =>
				chat.root.run(async (ctx) => {
					const [one] = await ctx.db.query("moderation_reports").collect();
					await ctx.db.patch("moderation_reports", one._id, {
						reason: "safety_concern",
					});
				}),
		],
	])("doesn't count %s", async (_, happens) => {
		const chat = await openChat();
		await uphold(chat, await reported(chat));
		await happens(chat);
		await uphold(chat, await reported(chat));
		expect(await restrictions(chat)).toEqual([]);
	});

	it("counts what happened, not how often it was reported", async () => {
		const chat = await openChat();
		const itemId = await send(chat.xolacer, chat);
		await uphold(chat, await reported(chat, { itemId }));
		await uphold(
			chat,
			await reported(chat, {
				itemId,
				reporterProfileId: undefined,
				source: "classifier",
			})
		);
		await uphold(
			chat,
			await reported(chat, { itemId: undefined, latestItemId: itemId })
		);
		expect(await restrictions(chat)).toEqual([]);
		await uphold(chat, await reported(chat));
		expect(await restrictions(chat)).toHaveLength(1);
	});

	it("never comes of a worry about their safety, or for an account that is gone", async () => {
		const chat = await openChat();
		await uphold(chat, await reported(chat));
		await uphold(chat, await reported(chat, { reason: "safety_concern" }));
		const reportId = await reported(chat);
		await chat.root.run((ctx) =>
			ctx.db.patch("users", chat.xolacer.userId, { accountStatus: "deleted" })
		);
		await uphold(chat, reportId);
		expect(await restrictions(chat)).toEqual([]);
	});

	it("counts one behind any number of worries about their safety", async () => {
		const chat = await openChat();
		await uphold(chat, await reported(chat));
		await chat.root.run(async (ctx) => {
			for (let n = 0; n < 200; n += 1) {
				await ctx.db.insert("moderation_reports", {
					createdAt: Date.now(),
					priority: "xolacer",
					reason: "safety_concern",
					resolvedAt: Date.now() + 1,
					source: "member",
					status: "actioned",
					subjectProfileId: chat.xolacer.profileId,
				});
			}
		});
		await uphold(chat, await reported(chat));
		expect(await restrictions(chat)).toHaveLength(1);
	});

	it("counts what one person reported from a page as one thing, their account deleted or not", async () => {
		const chat = await openChat();
		const { root, seeker } = chat;
		const fromPage = {
			conversationId: undefined,
			itemId: undefined,
			latestItemId: undefined,
		};
		const made = [
			await reported(chat, fromPage),
			await reported(chat, fromPage),
		];
		// Of someone else, which is another thing.
		await reported(chat, {
			...fromPage,
			subjectProfileId: seeker.profileId,
		});
		await uphold(chat, made[0] as string);
		await root.run((ctx) => drainReportsMade(ctx, seeker.profileId));
		await uphold(chat, made[1] as string);
		expect(await restrictions(chat)).toEqual([]);
		const incidents = await root.run(async (ctx) =>
			(await ctx.db.query("moderation_reports").collect()).map(
				({ incident }) => incident
			)
		);
		expect(new Set(incidents).size).toBe(2);
	});

	it("is refused when the page said it wouldn't restrict them, or would", async () => {
		const chat = await openChat();
		const [first, second, third] = [
			await reported(chat),
			await reported(chat),
			await reported(chat),
		];
		const saw = { action: "uphold", restrictsToo: false } as const;
		await decide(chat, first, saw);
		// Another member of staff upheld the first while this page was open.
		await expectCode(() => decide(chat, second, saw), "changed");
		expect(await restrictions(chat)).toEqual([]);
		await expect(
			decide(chat, second, { action: "dismiss", restrictsToo: false })
		).resolves.toMatchObject({ changed: true });
		await decide(chat, third, { ...saw, restrictsToo: true });
		expect(await restrictions(chat)).toHaveLength(1);
		const last = await reported(chat, { itemId: undefined });
		await expectCode(
			() => decide(chat, last, { ...saw, restrictsToo: true }),
			"changed"
		);
	});

	it("starts to count again after a restriction, by staff's hand or its own, lifted too", async () => {
		const chat = await openChat();
		await uphold(chat, await reported(chat));
		// By hand, the second time: that is all it brings.
		await decide(chat, await reported(chat), {
			action: "restrict",
			length: "day",
		});
		const [only, ...more] = await restrictions(chat);
		expect(only).toMatchObject({ by: "staff" });
		expect(more).toEqual([]);
		await staff(chat).mutation(chatSanctions.lift, {
			restrictionId: only?._id as Id<"moderation_restrictions">,
		});
		await uphold(chat, await reported(chat));
		expect(await restrictions(chat)).toHaveLength(1);
		await uphold(chat, await reported(chat));
		expect(await restrictions(chat)).toMatchObject([{}, { by: "auto" }]);
	});

	it("takes the place of a shorter one that is running", async () => {
		const chat = await openChat();
		const first = await reported(chat);
		const second = await reported(chat);
		const last = await reported(chat);
		await decide(chat, first, { action: "restrict", length: "day" });
		later(HOUR);
		await uphold(chat, second);
		const until = Date.now() + 7 * DAY;
		expect(await uphold(chat, last)).toMatchObject({ restrictedUntil: until });
		expect(await active(chat)).toMatchObject([
			{ by: "auto", reportId: last, until },
		]);
		expect(await restrictions(chat)).toMatchObject([
			{ by: "staff", until: Date.now() },
			{ by: "auto" },
		]);
	});

	it("brings nothing shorter than what is running", async () => {
		const chat = await openChat();
		await decide(chat, await reported(chat, { itemId: undefined }), {
			action: "restrict",
			length: "month",
		});
		await chat.root.run(async (ctx) => {
			for (const text of ["a", "b"]) {
				await ctx.db.insert("moderation_reports", {
					createdAt: Date.now(),
					otherText: text,
					priority: "normal",
					reason: "harassment",
					resolvedAt: Date.now() + 1,
					source: "member",
					status: "actioned",
					subjectProfileId: chat.xolacer.profileId,
				});
			}
		});
		later(HOUR);
		const next = await reported(chat, {
			conversationId: undefined,
			itemId: undefined,
			latestItemId: undefined,
		});
		expect(await acts(chat, next)).toMatchObject({ restrictsToo: false });
		await uphold(chat, next);
		expect(await restrictions(chat)).toHaveLength(1);
	});
});

describe("whether they leave the roster with a ban", () => {
	const leaves = async (chat: Chat, more?: Partial<Report>) =>
		(await acts(chat, await reported(chat, more)))?.leavesRoster;
	const NO_CHAT = { conversationId: undefined, itemId: undefined };

	it("goes by what they are, not by what they are in this chat", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const ofSeeker = {
			itemId: undefined,
			reporterProfileId: xolacer.profileId,
			subjectProfileId: seeker.profileId,
		};
		expect(await leaves(chat)).toBe(true);
		expect(await leaves(chat, NO_CHAT)).toBe(true);
		expect(await leaves(chat, ofSeeker)).toBe(false);
		await becomeXolacer(seeker);
		expect(await leaves(chat, ofSeeker)).toBe(true);
		// These are off it already.
		const change = (fields: Partial<Doc<"xolacer_profiles">>) =>
			root.run(async (ctx) => {
				const rows = await ctx.db.query("xolacer_profiles").collect();
				for (const { _id, emotionalProfileId } of rows) {
					if (emotionalProfileId === seeker.profileId) {
						await ctx.db.patch("xolacer_profiles", _id, fields);
					}
				}
			});
		for (const [off, on] of [
			[{ complete: false }, { complete: true }],
			[{ active: false }, { active: true }],
			[{ moderationPausedAt: NOW }, { moderationPausedAt: undefined }],
		]) {
			await change(off);
			expect(await leaves(chat, ofSeeker)).toBe(false);
			await change(on);
			expect(await leaves(chat, ofSeeker)).toBe(true);
		}
		await root.run((ctx) =>
			ctx.db.patch("users", seeker.userId, { isXolacer: false })
		);
		expect(await leaves(chat, ofSeeker)).toBe(false);
	});
});

describe("a lock", () => {
	it("stops both, closes no report, and comes off from a closed one", async () => {
		const chat = await withReport();
		const { reportId, seeker, xolacer } = chat;
		const set = (locked: boolean) =>
			staff(chat).mutation(chatSanctions.setLock, { locked, reportId });
		expect(await acts(chat, reportId)).toMatchObject({ lock: {} });
		const revision = async () => (await rowOf(seeker))?.revision ?? 0;
		const before = await revision();
		const lockedAt = Date.now();
		await set(true);
		expect(await revision()).toBe(before + 1);
		later(HOUR);
		await set(true);
		for (const who of [seeker, xolacer]) {
			expect(await composerOf(who, chat)).toMatchObject({ state: "locked" });
			await expectCode(() => send(who, chat), "locked");
		}
		expect(await acts(chat, reportId)).toMatchObject({
			lock: { lockedAt },
		});
		expect(
			await staff(chat).query(chatReports.get, { reportId })
		).toMatchObject({ status: "open" });
		await decide(chat, reportId, { action: "dismiss" });
		expect(await composerOf(seeker, chat)).toMatchObject({ state: "locked" });
		await set(false);
		expect(await revision()).toBe(before + 2);
		expect(await composerOf(seeker, chat)).toEqual({ state: "can_send" });
		expect(await audited(chat)).toEqual([
			"chat_locked",
			"chat_report_dismiss",
			"chat_unlocked",
		]);
	});

	it.each<[string, (chat: Chat) => Promise<Id<"moderation_reports">>]>([
		[
			"a worry about someone's safety",
			(chat) => reported(chat, { reason: "safety_concern" }),
		],
		[
			"a report from outside any chat",
			(chat) =>
				reported(chat, { conversationId: undefined, itemId: undefined }),
		],
		[
			"a chat that ended",
			async (chat) => {
				const reportId = await reported(chat);
				await chat.xolacer.t.mutation(api.xolacers.lifecycle.end, {
					conversationId: chat.conversationId,
				});
				return reportId;
			},
		],
	])("isn't there for %s", async (_, make) => {
		const chat = await openChat();
		const reportId = await make(chat);
		expect(await acts(chat, reportId)).toMatchObject({ lock: null });
		await expectCode(
			() =>
				staff(chat).mutation(chatSanctions.setLock, {
					locked: true,
					reportId,
				}),
			"nothing_to_lock"
		);
	});
});

describe("the reporter's card", () => {
	const told = async (chat: Chat) =>
		(await cardsFor(chat.seeker, chat)).filter(
			({ kind }) => kind === "report_outcome"
		);

	it.each<[string, Partial<Report>, Decision, string]>([
		["acted", {}, { action: "hide" }, "acted"],
		["acted", {}, { action: "warn" }, "acted"],
		["acted", {}, { action: "restrict", length: "day" }, "acted"],
		["only looked", {}, { action: "uphold" }, "reviewed"],
		["only looked", {}, { action: "dismiss" }, "reviewed"],
		[
			"read of a worry",
			{ reason: "safety_concern" },
			{ action: "hide" },
			"worry",
		],
	])(
		"says that Xolace %s, once, and never what",
		async (_, of, decision, outcome) => {
			const chat = await withReport(of);
			await decide(chat, chat.reportId, decision);
			await decide(chat, chat.reportId, { action: "dismiss" });
			expect(await told(chat)).toEqual([
				{ canGoOn: true, kind: "report_outcome", outcome },
			]);
			expect(await rowOf(chat.seeker)).toMatchObject({ markedUnread: true });
			expect(
				await staff(chat).query(chatReports.get, { reportId: chat.reportId })
			).toMatchObject({ reporterToldAt: Date.now() });
		}
	);

	it("says that Xolace acted where the chat is locked, whatever was decided", async () => {
		const chat = await withReport();
		await staff(chat).mutation(chatSanctions.setLock, {
			locked: true,
			reportId: chat.reportId,
		});
		expect(await acts(chat, chat.reportId)).toMatchObject({ tells: "acted" });
		await decide(chat, chat.reportId, { action: "dismiss" });
		expect(await told(chat)).toMatchObject([{ outcome: "acted" }]);
	});

	it("doesn't offer to block or report again who is blocked, or in a chat that is over", async () => {
		const { block, end } = api.xolacers.lifecycle;
		for (const [side, over] of [
			["seeker", block],
			["xolacer", end],
		] as const) {
			const chat = await withReport();
			await chat[side].t.mutation(over, {
				conversationId: chat.conversationId,
			});
			await decide(chat, chat.reportId, { action: "dismiss" });
			expect(await told(chat)).toMatchObject([{ canGoOn: false }]);
		}
		const banned = await withReport();
		await decide(banned, banned.reportId, { action: "ban" });
		expect(await told(banned)).toMatchObject([
			{ canGoOn: false, outcome: "acted" },
		]);
	});

	it.each<[string, Partial<Report>, (chat: Chat) => Promise<unknown>]>([
		[
			"the check made it",
			{ reporterProfileId: undefined, source: "classifier" },
			async () => undefined,
		],
		[
			"it was made outside a chat",
			{ conversationId: undefined, itemId: undefined },
			async () => undefined,
		],
		[
			"its reporter deleted their account",
			{},
			({ root, seeker }) =>
				root.run((ctx) =>
					ctx.db.patch("users", seeker.userId, { accountStatus: "deleted" })
				),
		],
		[
			"its reporter was banned",
			{},
			({ root, seeker }) =>
				root.run((ctx) =>
					ctx.db.insert("moderation_restrictions", {
						by: "staff",
						createdAt: 0,
						kind: "ban",
						profileId: seeker.profileId,
					})
				),
		],
	])("has nobody to go to when %s", async (_, of, happens) => {
		const chat = await withReport(of);
		await happens(chat);
		expect(await acts(chat, chat.reportId)).toMatchObject({ tells: null });
		await decide(chat, chat.reportId, { action: "dismiss" });
		const items = await chat.root.run((ctx) =>
			ctx.db.query("chat_items").collect()
		);
		expect(items.filter(({ card }) => card?.kind === "report_outcome")).toEqual(
			[]
		);
		const report = await staff(chat).query(chatReports.get, {
			reportId: chat.reportId,
		});
		expect(report?.reporterToldAt).toBeUndefined();
	});

	it("is theirs alone, and the other's list says nothing of it", async () => {
		const chat = await withReport();
		const other = async () => [
			await cardsFor(chat.xolacer, chat),
			await rowOf(chat.xolacer),
		];
		const before = await other();
		await decide(chat, chat.reportId, { action: "dismiss" });
		expect(await other()).toEqual(before);
	});
});

describe("the restrictions in force", () => {
	it("has the banned, then those stopped the longest, and nobody whose time is up", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await decide(chat, await reported(chat), {
			action: "restrict",
			length: "day",
		});
		const reportId = await reported(chat, {
			itemId: undefined,
			reporterProfileId: xolacer.profileId,
			subjectProfileId: seeker.profileId,
		});
		await decide(chat, reportId, { action: "ban" });
		expect(await active(chat)).toMatchObject([
			{
				about: { name: "Camper AB12", role: "seeker" },
				by: "staff",
				byClerkUserId: STAFF,
				kind: "ban",
				reportId,
			},
			{ about: { name: "River", role: "xolacer" }, kind: "restrict" },
		]);
		expect(await active(chat, 1)).toHaveLength(1);
		later(DAY);
		expect(await active(chat)).toMatchObject([{ kind: "ban" }]);
		expect(JSON.stringify(await active({ root }))).not.toContain("cruel");
	});

	it("say of a restriction that they are banned too", async () => {
		const chat = await withReport();
		await decide(chat, chat.reportId, { action: "restrict", length: "week" });
		expect(await active(chat)).toMatchObject([{ isBannedToo: false }]);
		await decide(chat, await reported(chat, { itemId: undefined }), {
			action: "ban",
		});
		const [ban, restriction] = await active(chat);
		expect(ban).toMatchObject({ isBannedToo: false, kind: "ban" });
		expect(restriction).toMatchObject({ isBannedToo: true, kind: "restrict" });
		await staff(chat).mutation(chatSanctions.lift, {
			restrictionId: ban?._id as Id<"moderation_restrictions">,
		});
		expect(await active(chat)).toMatchObject([{ isBannedToo: false }]);
	});

	it("lifts one, once, in the log, and it stays on the report as lifted", async () => {
		const chat = await withReport();
		await decide(chat, chat.reportId, { action: "restrict", length: "week" });
		const [row] = await active(chat);
		const lift = () =>
			staff(chat).mutation(chatSanctions.lift, {
				restrictionId: row?._id as Id<"moderation_restrictions">,
			});
		later(HOUR);
		expect(await lift()).toEqual({ changed: true });
		expect(await lift()).toEqual({ changed: false });
		expect(await active(chat)).toEqual([]);
		await send(chat.xolacer, chat);
		expect(
			await staff(chat).query(chatReports.get, { reportId: chat.reportId })
		).toMatchObject({ restrictions: [{ liftedAt: expect.any(Number) }] });
		expect(await audited(chat)).toEqual([
			"chat_report_restrict",
			"chat_restriction_lifted",
		]);
	});

	it("says so of a ban, after which they read their chats again", async () => {
		const chat = await withReport();
		await decide(chat, chat.reportId, { action: "ban" });
		expect(await rowOf(chat.xolacer)).toBeUndefined();
		const ends = (await allScheduledCalls(chat.root)).filter(({ name }) =>
			name.endsWith("ban:endForBan")
		);
		expect(ends).toEqual([
			expect.objectContaining({ args: { profileId: chat.xolacer.profileId } }),
		]);
		const [row] = await active(chat);
		await staff(chat).mutation(chatSanctions.lift, {
			restrictionId: row?._id as Id<"moderation_restrictions">,
		});
		expect(await rowOf(chat.xolacer)).toBeDefined();
		expect(await audited(chat)).toEqual(["chat_report_ban", "chat_ban_lifted"]);
	});
});
