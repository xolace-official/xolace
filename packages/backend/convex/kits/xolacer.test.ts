// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { becomeXolacer } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import {
	admin,
	decide,
	declareAge,
	KIT,
	made,
	NOW,
	pageOf,
	setUp,
	submit,
	submitted,
} from "./review.helpers";

/**
 * A Xolacer's kits on the shelf (#1246): the vouched credit while they're in
 * good standing, their profile's list of them, and the way there from a kit.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: { capture: () => Promise.resolve() },
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: () =>
				Promise.resolve({
					content: [{ text: '{"flagged": []}', type: "text" }],
					id: crypto.randomUUID(),
					usage: { input_tokens: 500, output_tokens: 20 },
				}),
		},
	}),
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: () => Promise.resolve({ kind: "pass" }),
}));

beforeEach(() => {
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const kitsOf = (viewer: SeededUser, xolacer: SeededUser) =>
	viewer.t.query(api.kits.xolacer.onShelf, {
		xolacerProfileId: xolacer.profileId,
	});

/** A Xolacer with a kit on the shelf, and one they keep to themselves. */
async function xolacerWithKit() {
	const { maker, other } = await setUp();
	await becomeXolacer(maker);
	const { kitId, reviewId } = await submitted(maker);
	await decide(maker, reviewId);
	await made(maker, { name: "Mine alone" });
	return { kitId, maker, other };
}

const makerShown = async (viewer: SeededUser, kitId: string) => {
	const page = await pageOf(viewer, { kitId });
	return page.kind === "closed"
		? null
		: { type: page.kit.maker.type, xolacer: page.xolacerProfileId };
};

describe("a Xolacer's kit on the shelf", () => {
	it("is on their profile, alone, and its page leads there", async () => {
		const { kitId, maker, other } = await xolacerWithKit();

		expect(await kitsOf(other, maker)).toMatchObject([
			{ id: kitId, maker: { type: "xolacer" }, name: KIT.name },
		]);
		expect(await makerShown(other, kitId)).toEqual({
			type: "xolacer",
			xolacer: maker.profileId,
		});
		const browse = await other.t.query(api.kits.shelf.browse, {});
		expect(browse?.fromXolacersAndPartners.map(({ id }) => id)).toEqual([
			kitId,
		]);
		expect(browse?.fromStudents).toEqual([]);
	});

	it("isn't sent for review on the consent that didn't say it links to them", async () => {
		const { maker, other } = await setUp();
		await becomeXolacer(maker);
		const old = { consentVersion: "shelf.v1" };
		const theirs = await made(maker);
		expect(await submit(maker, theirs, old)).toEqual({
			code: "consent",
			ok: false,
		});
		expect(
			await maker.root.run((ctx) => ctx.db.query("kit_reviews").collect())
		).toEqual([]);
		expect(await submit(maker, theirs)).toEqual({ ok: true });

		// It says all there is to say to anyone else.
		await declareAge(other);
		expect(await submit(other, await made(other), old)).toEqual({ ok: true });
	});

	it("never names someone who made it while they weren't a Xolacer", async () => {
		const { maker, other } = await setUp();
		await becomeXolacer(maker);
		const xolacerIs = (isXolacer: boolean) =>
			maker.root.run((ctx) =>
				ctx.db.patch("users", maker.userId, { isXolacer })
			);
		// The team ended it; their Xolacer profile stays for when they come back.
		await xolacerIs(false);
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId);
		await xolacerIs(true);

		expect(await kitsOf(other, maker)).toEqual([]);
		expect(await makerShown(other, kitId)).toEqual({ type: "user" });
	});

	it("is vouched when they made it with their chats paused", async () => {
		const { maker, other } = await setUp();
		await becomeXolacer(maker);
		await maker.root.run(async (ctx) => {
			const profile = await ctx.db.query("xolacer_profiles").unique();
			if (profile) {
				await ctx.db.patch("xolacer_profiles", profile._id, { active: false });
			}
		});
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId);

		expect(await kitsOf(other, maker)).toMatchObject([{ id: kitId }]);
	});

	it("doesn't name the Xolacer behind a kit they made before they were one", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId);
		await becomeXolacer(maker);

		expect(await kitsOf(other, maker)).toEqual([]);
		expect(await makerShown(other, kitId)).toEqual({ type: "user" });
	});

	it.each<[string, (u: SeededUser) => Promise<unknown>]>([
		[
			"isn't a Xolacer any more",
			(u) =>
				u.root.run((ctx) =>
					ctx.db.patch("users", u.userId, { isXolacer: false })
				),
		],
		[
			"has their submissions paused",
			(u) =>
				u.root.run((ctx) =>
					ctx.db.insert("kit_maker_standing", {
						emotionalProfileId: u.profileId,
						pausedAt: NOW,
					})
				),
		],
		[
			"had another kit taken down",
			(u) =>
				u.root.run(async (ctx) => {
					const kits = await ctx.db.query("kits").collect();
					const spare = kits.find(({ shelf }) => shelf === "none");
					if (spare) {
						await ctx.db.patch("kits", spare._id, { shelf: "taken_down" });
					}
				}),
		],
	])("loses the vouched mark when its maker %s", async (_, change) => {
		const { kitId, maker, other } = await xolacerWithKit();
		await change(maker);

		expect(await makerShown(other, kitId)).toEqual({ type: "user" });
		expect(await kitsOf(other, maker)).toEqual([]);
		const browse = await other.t.query(api.kits.shelf.browse, {});
		expect(browse?.fromXolacersAndPartners).toEqual([]);
		expect(browse?.fromStudents.map(({ id }) => id)).toEqual([kitId]);
	});

	it("leads nowhere for someone they blocked, or with chat or kits off", async () => {
		const { kitId, maker, other } = await xolacerWithKit();

		vi.stubEnv("XOLACER_CHAT_ENABLED", "false");
		expect(await kitsOf(other, maker)).toEqual([]);
		expect(await makerShown(other, kitId)).toEqual({ type: "xolacer" });
		vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await kitsOf(other, maker)).toEqual([]);
		vi.stubEnv("KITS_ENABLED", "true");

		await maker.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				closedReason: "blocked",
				requestedAt: NOW,
				status: "closed",
				userProfileId: other.profileId,
				xolacerProfileId: maker.profileId,
			})
		);
		expect(await kitsOf(other, maker)).toEqual([]);
		expect(await makerShown(other, kitId)).toEqual({ type: "xolacer" });
	});

	it("is credited to a former maker with no way to their profile once withdrawn", async () => {
		const { kitId, maker, other } = await xolacerWithKit();
		await other.t.mutation(api.kits.install.add, { kitId });
		await maker.t.mutation(api.kits.share.stop, { kitId, offShelf: true });

		expect(await kitsOf(other, maker)).toEqual([]);
		expect(await makerShown(other, kitId)).toEqual({ type: "user" });
		const staff = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(staff?.state).toBe("withdrawn");
	});

	it("keeps their credit on the words Xolace checked when they share it by link after, and not on what they write next", async () => {
		const { kitId, maker, other } = await xolacerWithKit();
		await other.t.mutation(api.kits.install.add, { kitId });
		await maker.t.mutation(api.kits.share.stop, { kitId, offShelf: true });
		const link = () =>
			maker.t.action(api.kits.share.link, { firstName: "Efua", kitId });
		const makerOn = async (at: { kitId?: string; shareId?: string }) => {
			const page = await pageOf(other, at);
			return page.kind === "closed"
				? null
				: { ...page.kit.maker, kind: page.kind, to: page.xolacerProfileId };
		};
		const first = await link();
		const shareId = first.ok ? first.url.split("/").pop() : undefined;

		// Off the shelf, it doesn't lead to them: they said yes to that for the shelf.
		const checked = {
			credit: { firstName: "Efua", kind: "person" },
			kind: "shelf",
			to: undefined,
			type: "xolacer",
		};
		expect(await makerOn({ kitId })).toEqual(checked);
		expect(await makerOn({ shareId })).toEqual(checked);

		const draft = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			kitId,
			name: "Unread words",
			versionId: draft?.versionId ?? "",
		});
		await link();
		expect(await makerOn({ shareId })).toEqual({
			...checked,
			kind: "link_only",
			type: "user",
		});
		expect(await makerOn({ kitId })).toEqual(checked);
	});
});
