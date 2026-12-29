// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	becomeXolacer,
	expectCode,
	openChat,
	requestedPair,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../chat/moderation/check", (original) =>
	chatCheckMock(original<typeof import("../chat/moderation/check")>)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock());

/** Reporting and blocking before there is a chat (`docs/plan/chat-v1.md` §5.4). */

type Pair = Awaited<ReturnType<typeof requestedPair>>;
type Said = (typeof api.xolacers.beforeChat.reportAsker)["_args"];
const calls = api.xolacers.beforeChat;

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 12), toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

let keys = 0;
const asSaid = (more: Partial<Said>) => {
	keys += 1;
	return {
		alsoBlock: false,
		clientId: `key-${keys}`,
		reason: "harassment" as const,
		...more,
	};
};
const reportAsker = (
	{ t }: SeededUser,
	{ requestId }: Pick<Pair, "requestId">,
	more: Partial<Said> = {}
) => t.action(calls.reportAsker, { ...asSaid(more), requestId });
const reportXolacer = (
	{ t }: SeededUser,
	{ profileId }: SeededUser,
	more: Partial<Said> = {}
) =>
	t.action(calls.reportXolacer, {
		...asSaid(more),
		xolacerProfileId: profileId,
	});

const kept = (root: Pair["root"]) =>
	root.run(async (ctx) => ({
		blocks: await ctx.db.query("chat_blocks").collect(),
		escalations: await ctx.db.query("escalation_events").collect(),
		reports: await ctx.db.query("moderation_reports").collect(),
		snapshots: await ctx.db.query("moderation_snapshots").collect(),
	}));
const requestsOf = ({ t }: SeededUser) =>
	t.query(api.xolacers.requests.requests, {});
const listed = async ({ t }: SeededUser) =>
	(await t.query(api.xolacers.roster.directory, {})).xolacers.length;
const pageFor = ({ t }: SeededUser, { profileId }: SeededUser) =>
	t.query(api.xolacers.roster.profile, { xolacerProfileId: profileId });

/** A Xolacer, and a seeker who has never asked them. */
async function strangers() {
	const seeker = await asNewUser(1);
	const xolacer = await asNewUser(2, seeker.root);
	await becomeXolacer(xolacer);
	return { root: seeker.root, seeker, xolacer };
}

describe("reporting before there is a chat", () => {
	it("takes a Xolacer's report of who asked them, with no message to show, and leaves the request waiting", async () => {
		const pair = await requestedPair();
		const { root, seeker, xolacer } = pair;
		await reportAsker(xolacer, pair);
		const { blocks, reports, snapshots } = await kept(root);
		expect(reports).toEqual([
			expect.objectContaining({
				priority: "normal",
				reporterProfileId: xolacer.profileId,
				subjectProfileId: seeker.profileId,
			}),
		]);
		expect(reports[0]).not.toHaveProperty("conversationId");
		expect(snapshots).toMatchObject([{ items: [], reportId: reports[0]?._id }]);
		expect(blocks).toEqual([]);
		expect((await requestsOf(xolacer)).incoming).toHaveLength(1);
	});

	it("keeps a Xolacer's page as it was", async () => {
		const { root, seeker, xolacer } = await strangers();
		const shows = (now: { bio: string; displayName: string }) =>
			root.run(async (ctx) => {
				const profile = await ctx.db.query("xolacer_profiles").first();
				if (profile) {
					await ctx.db.patch("xolacer_profiles", profile._id, now);
				}
			});
		await shows({ bio: "I listen", displayName: "River" });
		await reportXolacer(seeker, xolacer, { reason: "outside_role" });
		await shows({ bio: "Another", displayName: "Another" });
		const { reports, snapshots } = await kept(root);
		expect(reports).toMatchObject([
			{ priority: "xolacer", subjectProfileId: xolacer.profileId },
		]);
		expect(snapshots).toMatchObject([
			{ items: [], page: { bio: "I listen", name: "River" } },
		]);
	});

	it("still takes it once the request has been answered or the Xolacer has left the roster", async () => {
		const pair = await requestedPair();
		const { requestId, root, seeker, xolacer } = pair;
		await xolacer.t.mutation(api.xolacers.requests.decline, { requestId });
		await reportAsker(xolacer, pair);
		await root.run(async (ctx) => {
			const profile = await ctx.db.query("xolacer_profiles").first();
			if (profile) {
				await ctx.db.patch("xolacer_profiles", profile._id, { active: false });
			}
		});
		await reportXolacer(seeker, xolacer);
		expect((await kept(root)).reports).toHaveLength(2);
	});

	it("refuses anyone else's request, their own page and one that isn't there", async () => {
		const pair = await requestedPair();
		const { requestId, root, seeker, xolacer } = pair;
		const stranger = await asNewUser(3, root);
		for (const who of [seeker, stranger]) {
			await expectCode(() => reportAsker(who, pair), "chat_request_gone");
			await expectCode(
				() => who.t.mutation(calls.blockAsker, { requestId }),
				"chat_request_gone"
			);
		}
		for (const [who, whose] of [
			[xolacer, xolacer],
			[stranger, seeker],
		] as const) {
			await expectCode(() => reportXolacer(who, whose), "chat_not_found");
			await expectCode(
				() =>
					who.t.mutation(calls.blockXolacer, {
						xolacerProfileId: whose.profileId,
					}),
				"chat_not_found"
			);
		}
		await expect(
			reportAsker(xolacer, pair, { reason: "outside_role" })
		).rejects.toThrow();
		expect(await kept(root)).toMatchObject({ blocks: [], reports: [] });
	});

	it("tells staff of a worry once a day for each who says it", async () => {
		const { root, seeker, xolacer } = await strangers();
		const other = await asNewUser(3, root);
		const reason = "safety_concern";
		await reportXolacer(seeker, xolacer, { reason });
		vi.setSystemTime(Date.now() + 1000);
		await root.run(async (ctx) => {
			const report = await ctx.db.query("moderation_reports").first();
			if (report) {
				await ctx.db.patch("moderation_reports", report._id, {
					status: "dismissed",
				});
			}
		});
		await reportXolacer(seeker, xolacer, { reason });
		expect((await kept(root)).escalations).toHaveLength(1);
		await reportXolacer(other, xolacer, { reason });
		expect((await kept(root)).escalations).toHaveLength(2);
	});

	it("doesn't pause a Xolacer for people they never had a chat with", async () => {
		const { root, seeker, xolacer } = await openChat();
		const viewer = await asNewUser(30, root);
		for (const n of [31, 32]) {
			await reportXolacer(await asNewUser(n, root), xolacer);
		}
		expect(await listed(viewer)).toBe(1);
		// One who has one counts from their page too.
		await reportXolacer(seeker, xolacer);
		expect(await listed(viewer)).toBe(1);
		const second = await openChat({
			seeker: await asNewUser(33, root),
			xolacer,
		});
		await reportXolacer(second.seeker, xolacer);
		expect(await listed(viewer)).toBe(0);
	});

	it("takes the same of two Xolacers for two reports", async () => {
		const { root, seeker, xolacer } = await strangers();
		const other = await asNewUser(3, root);
		await becomeXolacer(other);
		await reportXolacer(seeker, xolacer);
		await reportXolacer(seeker, other);
		expect((await kept(root)).reports).toHaveLength(2);
	});

	it("takes the same from their page and from the chat for two reports", async () => {
		const { conversationId, root, seeker, xolacer } = await openChat();
		await reportXolacer(seeker, xolacer);
		await reportXolacer(seeker, xolacer);
		await seeker.t.action(api.chat.reports.reportPerson, {
			...asSaid({}),
			conversationId,
		});
		expect((await kept(root)).reports).toHaveLength(2);
	});
});

describe("blocking before there is a chat", () => {
	it.each(["alone", "with a report"])(
		"gives who asked the usual no, and never lets them ask again (%s)",
		async (how) => {
			const pair = await requestedPair();
			const { requestId, root, seeker, xolacer } = pair;
			if (how === "alone") {
				await xolacer.t.mutation(calls.blockAsker, { requestId });
				await xolacer.t.mutation(calls.blockAsker, { requestId });
			} else {
				await reportAsker(xolacer, pair, { alsoBlock: true });
			}
			expect((await requestsOf(xolacer)).incoming).toEqual([]);
			expect(await requestsOf(seeker)).toMatchObject({
				answered: [{ answer: "declined", canOpen: false }],
				outgoing: [],
			});
			expect((await kept(root)).blocks).toHaveLength(1);
			expect(await listed(seeker)).toBe(0);
		}
	);

	it("says so of a block that an earlier try made", async () => {
		const pair = await requestedPair();
		const sent = { clientId: "lost-answer" };
		await reportAsker(pair.xolacer, pair, { ...sent, alsoBlock: true });
		expect(await reportAsker(pair.xolacer, pair, sent)).toEqual({
			blocked: true,
		});
	});

	it.each(["alone", "with a report"])(
		"takes a Xolacer from everywhere a seeker could meet them (%s)",
		async (how) => {
			const { root, seeker, xolacer } = await strangers();
			await root.run(async (ctx) => {
				const profile = await ctx.db.query("xolacer_profiles").first();
				if (profile) {
					await ctx.db.patch("xolacer_profiles", profile._id, {
						specialties: ["grief"],
					});
				}
			});
			const suggested = () =>
				seeker.t.query(api.xolacerChat.specialtySuggestion, {
					specialty: "grief",
				});
			expect(await listed(seeker)).toBe(1);
			expect(await suggested()).not.toBeNull();
			const xolacerProfileId: Id<"emotional_profiles"> = xolacer.profileId;
			if (how === "alone") {
				await seeker.t.mutation(calls.blockXolacer, { xolacerProfileId });
			} else {
				await reportXolacer(seeker, xolacer, { alsoBlock: true });
			}
			expect((await kept(root)).blocks).toHaveLength(1);
			expect(await listed(seeker)).toBe(0);
			expect(await pageFor(seeker, xolacer)).toBeNull();
			expect(await suggested()).toBeNull();
			await seeker.t.mutation(api.age.declarations.declare, {
				dateOfBirth: "1990-05-01",
				platform: "ios",
				promptVersion: "xolacer_chat.v1",
				surface: "xolacer_chat",
			});
			await expectCode(
				() =>
					seeker.t.action(api.xolacers.requests.requestNow, {
						xolacerProfileId,
					}),
				"not_taking"
			);
			vi.stubEnv("CHAT_V1_LIVE", "false");
			expect(await seeker.t.query(api.xolacerChat.directory, {})).toEqual([]);
		}
	);

	it("does nothing while Chat v1 is off", async () => {
		const pair = await requestedPair();
		const { requestId, seeker, xolacer } = pair;
		vi.stubEnv("CHAT_V1_LIVE", "false");
		const { profileId: xolacerProfileId } = xolacer;
		for (const call of [
			() => reportAsker(xolacer, pair),
			() => reportXolacer(seeker, xolacer),
			() => xolacer.t.mutation(calls.blockAsker, { requestId }),
			() => seeker.t.mutation(calls.blockXolacer, { xolacerProfileId }),
		]) {
			await expectCode(call, "not_live");
		}
	});
});
