// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

/** What anyone on the web may read of a kit by its share link (#1241). */

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: { capture: () => Promise.resolve() },
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

const NOW = Date.UTC(2026, 11, 22, 12);
const SHARE_ID = "abcdefghijklmnopqrstuvwx";
const CLOSED = '{"kind":"closed"}';
const LINK_ONLY = '{"kind":"link_only"}';

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** A listed kit with an open link: an exercise since retired, with a key and a note. */
async function listedKit(u: SeededUser) {
	const exerciseId = await u.root.run((ctx) =>
		ctx.db.insert("exercises", {
			active: true,
			createdAt: NOW,
			estimatedMinutes: 2,
			intensityRange: { max: 10, min: 0 },
			steps: [{ content: "Breathe in.", order: 1, type: "breath" }],
			targetEmotions: [],
			title: "reset",
			type: "breathing",
			updatedAt: NOW,
		})
	);
	const kitId = await u.root.mutation(internal.kits.seed.seedTeamKit, {
		coverKey: "dusk",
		forWhen: "The night before an exam",
		items: [
			{
				contentKey: "reset",
				howToTell: "Your shoulders drop",
				kind: "exercise",
				name: "Reset",
				note: "It got me through finals",
				steps: [],
				whenToUse: "When your head won't stop",
			},
			{
				action: { kind: "timer", minutes: 10 },
				howToTell: "You can start the next page",
				kind: "plain",
				name: "Ten minutes away",
				steps: ["Phone in another room"],
				whenToUse: "When revision stops going in",
			},
			{
				action: { kind: "reach_out", slot: "someone who makes you laugh" },
				howToTell: "",
				kind: "plain",
				name: "Call someone",
				steps: [],
				whenToUse: "When it all gets loud",
			},
		],
		name: "Exam night, sorted",
		needs: [
			{ label: "Exams", slug: "exams" },
			{ label: "Can't sleep", slug: "sleep" },
		],
	});
	await u.root.run(async (ctx) => {
		await ctx.db.patch("exercises", exerciseId, { active: false });
		// The team hid this one: its label must not show.
		const hidden = await ctx.db
			.query("kit_needs")
			.withIndex("by_slug", (q) => q.eq("slug", "sleep"))
			.first();
		if (!hidden) {
			throw new Error("no need to hide");
		}
		await ctx.db.patch("kit_needs", hidden._id, { active: false });
		await ctx.db.insert("kit_links", {
			createdAt: NOW,
			kitId,
			shareId: SHARE_ID,
		});
	});
	return kitId;
}

const patchKit = (
	u: SeededUser,
	kitId: Id<"kits">,
	fields: Partial<Doc<"kits">>
) => u.root.run((ctx) => ctx.db.patch("kits", kitId, fields));

const get = (u: SeededUser, query = `?id=${SHARE_ID}`) =>
	u.root.fetch(`/kits/page${query}`, { method: "GET" });

describe("GET /kits/page", () => {
	it("gives a shelf kit's album and nothing that names its rows, its content or its maker's profile", async () => {
		const u = await asNewUser();
		const kitId = await listedKit(u);
		await patchKit(u, kitId, {
			credit: { campus: "KNUST", firstName: "Efua", kind: "person" },
			makerType: "xolacer",
			makerUserId: u.profileId,
		});
		await u.root.run(async (ctx) => {
			await ctx.db.patch("users", u.userId, { isXolacer: true });
			await ctx.db.insert("xolacer_profiles", {
				active: true,
				complete: true,
				createdAt: 0,
				emotionalProfileId: u.profileId,
				updatedAt: 0,
			});
		});

		const res = await get(u);

		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toBe("application/json");
		expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
		expect(await res.json()).toEqual({
			kind: "shelf",
			kit: {
				coverKey: "dusk",
				forWhen: "The night before an exam",
				items: [
					{
						howToTell: "Your shoulders drop",
						kind: "exercise",
						name: "Reset",
						note: "It got me through finals",
						steps: [],
						unavailable: true,
						whenToUse: "When your head won't stop",
					},
					{
						action: { kind: "timer", minutes: 10 },
						howToTell: "You can start the next page",
						kind: "plain",
						name: "Ten minutes away",
						steps: ["Phone in another room"],
						whenToUse: "When revision stops going in",
					},
					{
						action: { kind: "reach_out", slot: "someone who makes you laugh" },
						howToTell: "",
						kind: "plain",
						name: "Call someone",
						steps: [],
						whenToUse: "When it all gets loud",
					},
				],
				maker: {
					credit: { campus: "KNUST", firstName: "Efua", kind: "person" },
					type: "xolacer",
				},
				name: "Exam night, sorted",
				needs: ["Exams"],
			},
		});
	});

	it("says only that a link-only kit is one: none of its words, nor its maker's name", async () => {
		const u = await asNewUser();
		const kitId = await listedKit(u);
		await u.root.run(async (ctx) => {
			const kit = await ctx.db.get("kits", kitId);
			const link = await ctx.db.query("kit_links").first();
			if (!(link && kit?.liveVersionId)) {
				throw new Error("no link");
			}
			await ctx.db.patch("kit_links", link._id, {
				sentVersionId: kit.liveVersionId,
			});
			await ctx.db.patch("kits", kitId, {
				credit: { firstName: "Efua", kind: "person" },
				makerType: "user",
				makerUserId: u.profileId,
				shelf: "none",
			});
		});

		expect(await (await get(u)).text()).toBe(LINK_ONLY);
	});

	it("answers every link that opens nothing the same way", async () => {
		const u = await asNewUser();
		const kitId = await listedKit(u);
		const answers: [string, string | null, number][] = [];
		const ask = async (query?: string) => {
			const res = await get(u, query);
			answers.push([
				await res.text(),
				res.headers.get("Cache-Control"),
				res.status,
			]);
		};

		await ask("?id=zzzzzzzzzzzzzzzzzzzzzzzz");
		await ask("?id=");
		await ask("");
		// Off the shelf with no version its maker sent.
		await patchKit(u, kitId, { shelf: "none" });
		await ask();
		for (const shelf of ["delisted", "taken_down", "withdrawn"] as const) {
			await patchKit(u, kitId, { shelf });
			await ask();
		}
		await patchKit(u, kitId, { shelf: "listed" });
		vi.stubEnv("KITS_ENABLED", "false");
		await ask();
		vi.unstubAllEnvs();
		expect(await (await get(u)).json()).toMatchObject({ kind: "shelf" });
		await u.root.run(async (ctx) => {
			const link = await ctx.db.query("kit_links").first();
			if (link) {
				await ctx.db.patch("kit_links", link._id, { closedAt: NOW });
			}
		});
		await ask();

		expect(answers).toHaveLength(9);
		for (const answer of answers) {
			expect(answer).toEqual([CLOSED, "public, max-age=60", 200]);
		}
	});
});
