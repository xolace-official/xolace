// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { drainReportsMade } from "../chat/moderation/reports";
import { stopped } from "../test/asking.helpers";
import {
	allScheduledCalls,
	becomeXolacer,
	expectCode,
	manyOf,
	openChat,
	pairWithLimits,
	type requestedPair,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { unpause } from "./pause";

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

/** A Xolacer whom two seekers reported, until staff have looked (`docs/plan/chat-v1.md` §5.4). */

const NOW = Date.UTC(2026, 11, 28, 12);
const DAY = 24 * 60 * 60_000;
type Pair = Awaited<ReturnType<typeof requestedPair>>;
type Reason = (typeof api.chat.reports.reportPerson)["_args"]["reason"];

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const declare = ({ t }: SeededUser) =>
	t.mutation(api.age.declarations.declare, {
		dateOfBirth: "1990-05-01",
		platform: "ios",
		promptVersion: "xolacer_chat.v1",
		surface: "xolacer_chat",
	});

let users = 20;
async function newSeeker(root: Pair["root"]) {
	users += 1;
	const seeker = await asNewUser(users, root);
	await declare(seeker);
	return seeker;
}

/** A Xolacer with three open chats, each with a seeker of its own. */
async function withThree() {
	const first = await openChat();
	const { root, xolacer } = first;
	const chats = [first];
	for (let n = 0; n < 2; n += 1) {
		chats.push(await openChat({ seeker: await newSeeker(root), xolacer }));
	}
	const reports = async (at: number, reason: Reason = "harassment") => {
		const chat = chats[at];
		await chat?.seeker.t.action(api.chat.reports.reportPerson, {
			alsoBlock: false,
			clientId: `${at}-${Date.now()}-${reason}`,
			conversationId: chat.conversationId,
			reason,
		});
	};
	return { chats, first, reports, root, xolacer };
}

const pausedAt = ({ root, xolacer }: Pick<Pair, "root" | "xolacer">) =>
	root.run(
		async (ctx) =>
			(
				await ctx.db
					.query("xolacer_profiles")
					.withIndex("by_profile", (q) =>
						q.eq("emotionalProfileId", xolacer.profileId)
					)
					.unique()
			)?.moderationPausedAt
	);

const listed = async ({ t }: SeededUser) =>
	(await t.query(api.xolacers.roster.directory, {})).xolacers.length;
const pageFor = (
	{ t }: SeededUser,
	{ profileId }: Pick<SeededUser, "profileId">
) => t.query(api.xolacers.roster.profile, { xolacerProfileId: profileId });
const asks = ({ t }: SeededUser, { profileId }: SeededUser) =>
	t.action(api.xolacers.requests.requestNow, { xolacerProfileId: profileId });

describe("a Xolacer's pause", () => {
	it("comes with the second seeker to report them, not with a second report", async () => {
		const { reports, ...them } = await withThree();
		await reports(0);
		await reports(0, "money");
		expect(await pausedAt(them)).toBeNull();
		vi.setSystemTime(NOW + DAY);
		await reports(1, "outside_role");
		expect(await pausedAt(them)).toBe(NOW + DAY);
		vi.setSystemTime(NOW + 2 * DAY);
		await reports(2);
		expect(await pausedAt(them)).toBe(NOW + DAY);
	});

	it("comes however many reports each seeker made", async () => {
		const first = await openChat(await pairWithLimits());
		const { root, xolacer } = first;
		const second = await openChat({ seeker: await newSeeker(root), xolacer });
		await manyOf(
			root,
			"moderation_reports",
			() =>
				({
					conversationId: first.conversationId,
					countedFrom: first.seeker.profileId,
					createdAt: NOW,
					priority: "xolacer",
					reason: "harassment",
					reporterProfileId: first.seeker.profileId,
					source: "member",
					status: "open",
					subjectProfileId: xolacer.profileId,
				}) as const
		);
		await second.seeker.t.action(api.chat.reports.reportPerson, {
			alsoBlock: false,
			clientId: "key",
			conversationId: second.conversationId,
			reason: "harassment",
		});
		expect(await pausedAt({ root, xolacer })).toBe(NOW);
	});

	it("counts reports up to 30 days apart, and only open ones", async () => {
		const late = await withThree();
		await late.reports(0);
		vi.setSystemTime(NOW + 30 * DAY + 1);
		await late.reports(1);
		expect(await pausedAt(late)).toBeNull();
		vi.setSystemTime(NOW + 60 * DAY + 1);
		await late.reports(2);
		expect(await pausedAt(late)).toBe(NOW + 60 * DAY + 1);
	});

	it("doesn't count what staff have closed, a worry about their safety, or the check's reports", async () => {
		const { chats, reports, ...them } = await withThree();
		await reports(0);
		await them.root.run(async (ctx) => {
			const report = await ctx.db.query("moderation_reports").first();
			const conversationId = chats[1]?.conversationId;
			if (!(report && conversationId)) {
				throw new Error("No report");
			}
			await ctx.db.patch("moderation_reports", report._id, {
				status: "dismissed",
			});
			await ctx.db.insert("moderation_reports", {
				conversationId,
				createdAt: Date.now(),
				priority: "severe",
				reason: "threat",
				source: "classifier",
				status: "open",
				subjectProfileId: them.xolacer.profileId,
			});
		});
		await reports(1);
		await reports(2, "safety_concern");
		expect(await pausedAt(them)).toBeNull();
	});

	it("doesn't count someone who has deleted their account", async () => {
		const { first, reports, ...them } = await withThree();
		await reports(0);
		await them.root.run((ctx) => drainReportsMade(ctx, first.seeker.profileId));
		await reports(1);
		expect(await pausedAt(them)).toBeNull();
		await reports(2);
		expect(await pausedAt(them)).toBe(NOW);
	});

	it("doesn't come from what Xolacers say of them as a seeker", async () => {
		const { root, ...first } = await openChat();
		const { seeker } = first;
		await becomeXolacer(seeker);
		const other = await newSeeker(root);
		await becomeXolacer(other);
		const chats = [first, await openChat({ seeker, xolacer: other })];
		for (const { conversationId, xolacer } of chats) {
			await xolacer.t.action(api.chat.reports.reportPerson, {
				alsoBlock: false,
				clientId: "key",
				conversationId,
				reason: "harassment",
			});
		}
		expect(await pausedAt({ root, xolacer: seeker })).toBeNull();
	});

	it("takes them off the roster and their page, and refuses who asks as if they took nobody", async () => {
		const { first, reports, root, xolacer } = await withThree();
		const seeker = await newSeeker(root);
		const reporter = first.seeker;
		expect(await listed(seeker)).toBe(1);
		await reports(0);
		await reports(1);

		expect(await listed(seeker)).toBe(0);
		expect(await pageFor(seeker, xolacer)).toBeNull();
		await expectCode(() => asks(seeker, xolacer), "not_taking");
		// Those talking to them still can, and see their page.
		expect(await pageFor(reporter, xolacer)).toMatchObject({
			ask: { state: "accepted" },
		});
		expect(
			await reporter.t.query(api.chat.reads.thread, {
				conversationId: first.conversationId,
			})
		).toMatchObject({ composer: { state: "can_send" } });
	});

	it("keeps them from being suggested, and from builds on Stream if Chat v1 goes off again", async () => {
		const { reports, root, xolacer } = await withThree();
		const seeker = await newSeeker(root);
		await root.run(async (ctx) => {
			const page = await ctx.db.query("xolacer_profiles").first();
			if (page) {
				await ctx.db.patch("xolacer_profiles", page._id, {
					specialties: ["grief"],
				});
			}
		});
		const suggested = () =>
			seeker.t.query(api.xolacerChat.specialtySuggestion, {
				specialty: "grief",
			});
		expect(await suggested()).toMatchObject({
			xolacerProfileId: xolacer.profileId,
		});
		await reports(0);
		await reports(1);
		expect(await suggested()).toBeNull();

		vi.stubEnv("CHAT_V1_LIVE", "false");
		expect(await seeker.t.query(api.xolacerChat.directory, {})).toEqual([]);
		await expect(
			seeker.t.mutation(api.xolacerChat.requestConversation, {
				xolacerProfileId: xolacer.profileId,
			})
		).rejects.toThrow();
	});

	it("isn't suggested either while Xolace stops them, or to anyone it stops, but is on builds on Stream", async () => {
		const { root, xolacer } = await withThree();
		const seeker = await newSeeker(root);
		await root.run(async (ctx) => {
			const page = await ctx.db.query("xolacer_profiles").first();
			if (page) {
				await ctx.db.patch("xolacer_profiles", page._id, {
					specialties: ["grief"],
				});
			}
		});
		const suggested = () =>
			seeker.t.query(api.xolacerChat.specialtySuggestion, {
				specialty: "grief",
			});
		for (const who of [xolacer, seeker]) {
			await stopped(who, "restrict");
			expect(await suggested()).toBeNull();
			vi.stubEnv("CHAT_V1_LIVE", "false");
			expect(await suggested()).not.toBeNull();
			vi.stubEnv("CHAT_V1_LIVE", "true");
			await root.run(async (ctx) => {
				for (const { _id } of await ctx.db
					.query("moderation_restrictions")
					.collect()) {
					await ctx.db.delete("moderation_restrictions", _id);
				}
			});
			expect(await suggested()).not.toBeNull();
		}
	});

	it("is nowhere to be seen by the Xolacer", async () => {
		const { reports, xolacer } = await withThree();
		const seen = async () => ({
			mine: await xolacer.t.query(api.xolacerChat.myXolacerProfile, {}),
			page: await pageFor(xolacer, xolacer),
			requests: await xolacer.t.query(api.xolacers.requests.requests, {}),
		});
		const before = await seen();
		await reports(0);
		await reports(1);
		expect(await seen()).toEqual(before);
	});

	it("declines the asks already waiting, which the Xolacer can't accept meanwhile", async () => {
		const { reports, root, xolacer } = await withThree();
		const waiting: { by: SeededUser; id: Id<"xolacer_conversations"> }[] = [];
		for (let n = 0; n < 3; n += 1) {
			const by = await newSeeker(root);
			waiting.push({ by, id: await asks(by, xolacer) });
		}
		await reports(0);
		await reports(1);
		const [first] = waiting;
		await expectCode(
			() =>
				xolacer.t.mutation(api.xolacers.requests.accept, {
					requestId: first?.id as Id<"xolacer_conversations">,
				}),
			"chat_request_gone"
		);
		expect(await allScheduledCalls(root)).toContainEqual({
			args: { xolacerProfileId: xolacer.profileId },
			name: "xolacers/pause:declineWaitingFor",
		});
		// One of them had run out by then, which is no answer.
		const last = waiting.pop();
		await root.run(async (ctx) => {
			if (last) {
				await ctx.db.patch("xolacer_conversations", last.id, {
					requestExpiresAt: NOW - DAY,
				});
			}
		});
		await root.mutation(internal.xolacers.pause.declineWaitingFor, {
			xolacerProfileId: xolacer.profileId,
		});
		for (const { by } of waiting) {
			expect(
				await by.t.query(api.xolacers.requests.requests, {})
			).toMatchObject({
				answered: [
					expect.objectContaining({ answer: "declined", canOpen: false }),
				],
				outgoing: [],
			});
		}
		expect(
			await root.run((ctx) =>
				ctx.db.get(
					"xolacer_conversations",
					last?.id as Id<"xolacer_conversations">
				)
			)
		).toMatchObject({ closedReason: "expired" });
	});

	it("leaves the asks waiting if staff lifted it first", async () => {
		const { reports, root, xolacer } = await withThree();
		const by = await newSeeker(root);
		await asks(by, xolacer);
		await reports(0);
		await reports(1);
		await root.run((ctx) => unpause(ctx, xolacer.profileId, Date.now()));
		await root.mutation(internal.xolacers.pause.declineWaitingFor, {
			xolacerProfileId: xolacer.profileId,
		});
		expect(await by.t.query(api.xolacers.requests.requests, {})).toMatchObject({
			outgoing: [expect.anything()],
		});
	});

	it("declines them too when staff take the role away, but not once it is given back", async () => {
		const { root, xolacer } = await openChat();
		const [first, second] = [await newSeeker(root), await newSeeker(root)];
		await asks(first, xolacer);
		const clerkUserId = await root.run(
			async (ctx) =>
				(await ctx.db.get("users", xolacer.userId))?.authProviderAccountId ?? ""
		);
		const revoke = { clerkUserId, isXolacer: false };
		const decline = () =>
			root.mutation(internal.xolacers.pause.declineWaitingFor, {
				xolacerProfileId: xolacer.profileId,
			});
		await root.mutation(internal.admin.xolacers.promoteXolacer, revoke);
		expect(await allScheduledCalls(root)).toContainEqual({
			args: { xolacerProfileId: xolacer.profileId },
			name: "xolacers/pause:declineWaitingFor",
		});
		await decline();
		expect(
			await first.t.query(api.xolacers.requests.requests, {})
		).toMatchObject({
			answered: [
				expect.objectContaining({ answer: "declined", canOpen: false }),
			],
			outgoing: [],
		});

		await root.mutation(internal.admin.xolacers.promoteXolacer, {
			clerkUserId,
		});
		await asks(second, xolacer);
		await decline();
		expect(
			await second.t.query(api.xolacers.requests.requests, {})
		).toMatchObject({ outgoing: [expect.anything()] });
	});

	it("declines them 50 at a time until none waits", async () => {
		const { reports, root, xolacer } = await withThree();
		const id = await asks(await newSeeker(root), xolacer);
		await root.run(async (ctx) => {
			const ask = await ctx.db.get("xolacer_conversations", id);
			if (ask) {
				const { _creationTime, _id, ...same } = ask;
				for (let n = 0; n < 50; n += 1) {
					await ctx.db.insert("xolacer_conversations", same);
				}
			}
		});
		await reports(0);
		await reports(1);
		const rounds = async () =>
			(await allScheduledCalls(root)).filter(
				({ name }) => name === "xolacers/pause:declineWaitingFor"
			).length;
		const decline = () =>
			root.mutation(internal.xolacers.pause.declineWaitingFor, {
				xolacerProfileId: xolacer.profileId,
			});
		await decline();
		expect(await rounds()).toBe(2);
		await decline();
		expect(await rounds()).toBe(2);
	});

	it("lets a chat that rests be picked back up", async () => {
		const { chats, reports, xolacer } = await withThree();
		const { conversationId } = chats[2] as (typeof chats)[number];
		await xolacer.t.mutation(api.xolacers.lifecycle.rest, { conversationId });
		await reports(0);
		await reports(1);
		await chats[2]?.seeker.t.mutation(api.xolacers.lifecycle.pickBackUp, {
			conversationId,
		});
		expect(
			await xolacer.t.query(api.chat.reads.thread, { conversationId })
		).toMatchObject({ composer: { state: "can_send" } });
	});

	it("lets one be picked back up by a seeker who had asked again in it", async () => {
		const { chats, reports, root, xolacer } = await withThree();
		const { conversationId, seeker } = chats[2] as (typeof chats)[number];
		await xolacer.t.mutation(api.xolacers.lifecycle.rest, { conversationId });
		await asks(seeker, xolacer);
		await reports(0);
		await reports(1);
		await root.mutation(internal.xolacers.pause.declineWaitingFor, {
			xolacerProfileId: xolacer.profileId,
		});
		expect(
			await seeker.t.query(api.xolacers.requests.requests, {})
		).toMatchObject({
			answered: [expect.objectContaining({ answer: "declined" })],
		});
		await seeker.t.mutation(api.xolacers.lifecycle.pickBackUp, {
			conversationId,
		});
		expect(
			await xolacer.t.query(api.chat.reads.thread, { conversationId })
		).toMatchObject({ composer: { state: "can_send" } });
	});

	it("can be lifted, and then they are found again", async () => {
		const { reports, root, xolacer } = await withThree();
		const seeker = await newSeeker(root);
		await reports(0);
		await reports(1);
		await root.run((ctx) => unpause(ctx, xolacer.profileId, Date.now()));
		expect(await listed(seeker)).toBe(1);
		await asks(seeker, xolacer);
	});
});
