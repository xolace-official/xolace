// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { PieceWordsCheck } from "../ai/pieces/check";
import type { SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import {
	declareAge,
	edit,
	KIT,
	made,
	NOW,
	ownPiece,
	pageOf,
	plain,
	setUp,
	starting,
	submit,
	submitted,
} from "./review.helpers";

/**
 * Sending a kit for review (#1244), from its maker's side: every refusal, what
 * a submission holds, what waits while it does, and what erasing leaves.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
const captured = vi.hoisted(
	() => [] as { event: string; properties: object }[]
);
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, event: (typeof captured)[number]) => {
			captured.push(event);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

/** What the wording read flags, by part number, and Xolace's words for them. */
const model = vi.hoisted(() => ({
	asked: [] as string[],
	flagged: [] as number[] | "down",
	parts: [] as object[],
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { messages: { content: string }[]; system: string }) => {
				if (model.flagged === "down") {
					return Promise.reject(new Error("model down"));
				}
				const rewriting = args.system.includes("write new words");
				if (rewriting) {
					model.asked.push(args.messages[0]?.content ?? "");
				}
				const reply = rewriting
					? { parts: model.parts }
					: { flagged: model.flagged };
				return Promise.resolve({
					content: [{ text: JSON.stringify(reply), type: "text" }],
					id: crypto.randomUUID(),
					usage: { input_tokens: 500, output_tokens: 20 },
				});
			},
		},
	}),
}));

/** The safety check: `says` for words that hold `about`, a pass for the rest. */
const care = vi.hoisted(() => ({
	about: "",
	asked: [] as string[],
	says: { kind: "pass" } as PieceWordsCheck,
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: (parts: string[]) => {
		const words = parts.join("\n");
		care.asked.push(words);
		return Promise.resolve(
			words.includes(care.about) ? care.says : { kind: "pass" }
		);
	},
}));

beforeEach(() => {
	model.asked.length = 0;
	model.flagged = [];
	model.parts = [];
	care.about = "";
	care.asked.length = 0;
	care.says = { kind: "pass" };
	captured.length = 0;
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const reviews = (u: SeededUser) =>
	u.root.run((ctx) => ctx.db.query("kit_reviews").collect());

const kitDoc = (u: SeededUser, kitId: string) =>
	u.root.run(async (ctx) => {
		const id = ctx.db.normalizeId("kits", kitId);
		return id && (await ctx.db.get("kits", id));
	});

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

const states = async (u: SeededUser) =>
	(await u.t.query(api.kits.mine.made, {}))?.map(({ state }) => state);

const events = (name: string) => captured.filter((e) => e.event === name);

/** Nothing went to review: no row, nothing kept on the kit, no event. */
async function nothingSent(u: SeededUser, kitId: string) {
	expect(await reviews(u)).toEqual([]);
	const kit = await kitDoc(u, kitId);
	expect(kit?.submittedAt).toBeUndefined();
	expect(kit?.pendingReviewId).toBeUndefined();
	expect(events("kit_submitted")).toEqual([]);
}

describe("submitting a kit", () => {
	it("sends the version shown, due in 72 hours, and says so without a word of it", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);
		const versionId = (await starting(maker, kitId))?.versionId;

		expect(await submit(maker, kitId)).toEqual({ ok: true });

		expect(await reviews(maker)).toMatchObject([
			{
				consentVersion: "shelf.v1",
				credit: { campus: "KNUST", firstName: "Efua", kind: "person" },
				dueAt: NOW + 72 * 3_600_000,
				kitId,
				makerType: "user",
				state: "waiting",
				submittedAt: NOW,
				versionId,
			},
		]);
		expect(await kitDoc(maker, kitId)).toMatchObject({
			shelf: "none",
			submittedAt: NOW,
		});
		expect(events("kit_submitted")).toMatchObject([{ properties: {} }]);
		expect(await states(maker)).toEqual(["in_review"]);
	});

	it("asks an adult: age_required with no date of birth, age_restricted under 18", async () => {
		const { maker, other } = await setUp();
		const theirs = await made(other);
		expect(await submit(other, theirs)).toEqual({
			code: "age_required",
			ok: false,
		});
		await nothingSent(maker, theirs);

		await declareAge(other, "2010-01-01");
		expect(await submit(other, theirs)).toEqual({
			code: "age_restricted",
			ok: false,
		});
		expect((await starting(other, theirs))?.blocked).toBe("age_restricted");
		await nothingSent(maker, theirs);
	});

	it("refuses a paused maker", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);
		await maker.root.run((ctx) =>
			ctx.db.insert("kit_maker_standing", {
				emotionalProfileId: maker.profileId,
				pausedAt: NOW,
			})
		);

		expect(await submit(maker, kitId)).toEqual({
			code: "maker_paused",
			ok: false,
		});
		await nothingSent(maker, kitId);
	});

	it("takes one kit at a time from a maker", async () => {
		const { maker } = await setUp();
		await submitted(maker);
		const second = await made(maker, { name: "Sunday dread" });

		expect(await submit(maker, second)).toEqual({
			code: "one_waiting",
			ok: false,
		});
		expect(await reviews(maker)).toHaveLength(1);
	});

	it("refuses a kit whose content is gone", async () => {
		const { maker } = await setUp();
		const exerciseId = await maker.root.run((ctx) =>
			ctx.db.insert("exercises", {
				active: true,
				createdAt: NOW,
				estimatedMinutes: 2,
				intensityRange: { max: 10, min: 0 },
				steps: [],
				targetEmotions: [],
				title: "Box Breathing",
				type: "breathing",
				updatedAt: NOW,
			})
		);
		const kitId = await made(maker, {
			items: [
				plain("Box Breathing", {
					contentKey: "Box Breathing",
					kind: "exercise",
				} as never),
				plain("Walk"),
				plain("Make tea"),
			],
		});
		await maker.root.run((ctx) =>
			ctx.db.patch("exercises", exerciseId, { active: false })
		);

		expect(await submit(maker, kitId)).toEqual({
			code: "content_unavailable",
			ok: false,
		});
		await nothingSent(maker, kitId);
	});

	it("takes all three consents, to wording it knows, and a credit the shelf can show", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);
		const all = { everyone: true, health: true, licence: true };
		for (const more of [
			{ consents: { ...all, everyone: false } },
			{ consents: { ...all, health: false } },
			{ consents: { ...all, licence: false } },
			{ consentVersion: "shelf.v0" },
		]) {
			expect(await submit(maker, kitId, more)).toMatchObject({
				code: "consent",
			});
		}
		for (const credit of [
			{ firstName: "Efua Mensah" },
			{ firstName: "" },
			{ campus: "call me on 024", firstName: "Efua" },
		]) {
			expect(await submit(maker, kitId, { credit })).toMatchObject({
				code: "invalid_name",
			});
		}
		await nothingSent(maker, kitId);
	});

	it("is closed for someone else's kit and with kits off, and refuses a version that isn't the kit's now", async () => {
		const { maker, other } = await setUp();
		await declareAge(other);
		const kitId = await made(maker);
		const versionId = (await starting(maker, kitId))?.versionId;
		expect(await submit(other, kitId)).toMatchObject({ code: "closed" });

		await edit(maker, kitId, "Walk round the block");
		expect(await submit(maker, kitId, { versionId })).toMatchObject({
			code: "changed",
		});

		vi.stubEnv("KITS_ENABLED", "false");
		expect(await submit(maker, kitId)).toMatchObject({ code: "closed" });
		await nothingSent(maker, kitId);
	});
});

describe("the words of a submission", () => {
	it("are all read again on the server, however they passed before", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker, {
			items: [
				plain("Walk", { note: "It got me through" }),
				plain("Call a friend"),
				plain("Make tea"),
			],
		});
		await maker.t.action(api.kits.share.link, {
			acknowledged: true,
			firstName: "Efua",
			kitId,
		});
		care.asked.length = 0;

		expect(await submit(maker, kitId)).toEqual({ ok: true });

		const [line, rest] = care.asked;
		expect(line).toBe(KIT.forWhen);
		for (const words of ["Exam night", "Walk", "It got me through", "Make"]) {
			expect(rest).toContain(words);
		}
	});

	it("that read as a crisis make no review: the team hears once, the app opens the care sheet", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);
		care.about = KIT.forWhen;
		care.says = { kind: "crisis" };

		expect(await submit(maker, kitId)).toEqual({ code: "crisis", ok: false });

		await nothingSent(maker, kitId);
		const raised = await maker.root.run((ctx) =>
			ctx.db.query("escalation_events").collect()
		);
		expect(raised).toMatchObject([{ source: "kit" }]);
	});

	it("aren't sent when they can't be public or couldn't be checked", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);
		for (const kind of ["content", "unavailable"] as const) {
			care.says = { kind };
			expect(await submit(maker, kitId)).toEqual({ code: kind, ok: false });
		}
		care.says = { kind: "pass" };
		model.flagged = "down";
		expect(await submit(maker, kitId)).toEqual({
			code: "unavailable",
			ok: false,
		});
		await nothingSent(maker, kitId);
	});

	it("that name someone are refused with Xolace's words for each, and go once changed", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker, {
			items: [plain("Call Kofi"), plain("Walk"), plain("Make tea")],
			name: "Kofi's exam kit",
		});
		model.flagged = [1, 3];
		model.parts = [
			{ name: "Exam night", part: 1, says: ["Kofi"], why: ["names_person"] },
			{
				name: "Call someone who makes you laugh",
				part: 2,
				says: ["Kofi"],
				slot: "someone who makes you laugh",
				why: ["names_person"],
			},
		];

		const refused = await submit(maker, kitId);

		expect(refused).toMatchObject({
			code: "kept_wording",
			wording: {
				items: [
					{
						suggestion: {
							action: {
								kind: "reach_out",
								slot: "someone who makes you laugh",
							},
							flags: ["names_person"],
							name: "Call someone who makes you laugh",
							says: ["Kofi"],
						},
					},
				],
				name: { xolaces: "Exam night" },
			},
		});
		expect(model.asked[0]).not.toContain("Walk");
		await nothingSent(maker, kitId);

		await edit(maker, kitId, "Call someone who makes you laugh");
		model.flagged = [];
		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("a maker kept over Xolace's flag must change too, whatever the read says", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker, {
			items: [
				plain("Call Kofi", { keptFlags: ["names_person"] }),
				plain("Walk"),
				plain("Make tea"),
			],
		});

		const { versionId } = (await starting(maker, kitId)) ?? { versionId: "" };
		const looked = await maker.t.action(api.kits.review.wording, {
			kitId,
			versionId,
		});
		expect(looked).toMatchObject({
			ok: true,
			wording: { items: [{ suggestion: { flags: ["names_person"] } }] },
		});
		expect(await submit(maker, kitId)).toMatchObject({ code: "kept_wording" });

		await edit(maker, kitId, "Call a friend");
		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("kept in who to reach goes once that changes, with nothing else", async () => {
		const { maker } = await setUp();
		const reach = (slot: string) => ({
			...KIT,
			items: [
				plain("Reach out", {
					action: { kind: "reach_out", slot },
					keptFlags: ["names_person"],
				} as never),
				plain("Walk"),
				plain("Make tea"),
			],
		});
		const kitId = await made(maker, reach("Kofi"));
		const editing = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		const itemKeys = editing?.items.map(({ itemKey }) => itemKey) ?? [];

		await maker.t.mutation(api.kits.make.saveVersion, {
			...reach("someone who gets it"),
			items: reach("someone who gets it").items.map((item, i) => ({
				...item,
				itemKey: itemKeys[i],
			})),
			kitId,
			versionId: editing?.versionId ?? "",
		});

		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("in a vent never go to the model that writes: they come back to edit", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker, {
			items: [
				plain("Tell Kofi's photo", { kind: "vent" } as never),
				plain("Walk"),
				plain("Make tea"),
			],
		});
		model.flagged = [3];

		expect(await submit(maker, kitId)).toMatchObject({
			code: "kept_wording",
			wording: { items: [{ suggestion: { flags: [], says: [] } }] },
		});
		expect(model.asked).toEqual([]);
	});
});

describe("the consent screen", () => {
	it("is told what the shelf shows besides the kit's own words", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);

		expect(await starting(maker, kitId)).toMatchObject({
			makerType: "user",
			needs: [{ label: "Exams", slug: "exams" }],
		});
		expect(await starting(maker, kitId)).not.toHaveProperty("remixOf");
	});
});

describe("a maker's own piece", () => {
	it("isn't agreed to for a link by sending the kit for review", async () => {
		const { maker } = await setUp();
		const pieceId = await ownPiece(maker);
		const kitId = await made(maker, {
			items: [
				plain("My calm one", { contentKey: pieceId, kind: "piece" } as never),
				plain("Walk"),
				plain("Make tea"),
			],
		});
		expect((await starting(maker, kitId))?.hasPiece).toBe(true);

		expect(await submit(maker, kitId)).toEqual({ ok: true });
		await maker.t.mutation(api.kits.review.takeBack, { kitId });
		const byLink = (agreedPiece?: true) =>
			maker.t.action(api.kits.share.link, {
				agreedPiece,
				firstName: "Efua",
				kitId,
			});

		expect(await byLink()).toMatchObject({
			ask: { piece: true },
			ok: false,
		});
		expect(await byLink(true)).toMatchObject({ ok: true });
	});
});

describe("while a kit waits", () => {
	it("can't be edited until it's taken back, and then goes again", async () => {
		const { maker, other } = await setUp();
		const { kitId } = await submitted(maker);
		const page = await pageOf(maker, { kitId });
		expect(page).toMatchObject({ review: { state: "waiting" } });
		expect(page).not.toHaveProperty("canEdit");
		expect(page).not.toHaveProperty("canSubmit");
		expect(await edit(maker, kitId, "Walk far")).toBe("not editable");
		expect(
			await maker.t.mutation(api.kits.make.saveVersion, {
				...KIT,
				kitId,
				versionId: "",
			})
		).toMatchObject({ code: "closed" });

		expect(
			await other.t.mutation(api.kits.review.takeBack, { kitId })
		).toMatchObject({ code: "closed" });
		expect(await maker.t.mutation(api.kits.review.takeBack, { kitId })).toEqual(
			{ ok: true }
		);

		expect(await reviews(maker)).toMatchObject([{ state: "taken_back" }]);
		// It was submitted once, so it never reads as a draft again.
		expect((await kitDoc(maker, kitId))?.submittedAt).toBe(NOW);
		expect(await maker.t.query(api.kits.mine.made, {})).toMatchObject([
			{ state: "taken_back" },
		]);
		expect(await pageOf(maker, { kitId })).toMatchObject({
			canEdit: true,
			canSubmit: true,
		});
		expect((await starting(maker, kitId))?.credit).toEqual({
			campus: "KNUST",
			firstName: "Efua",
		});
		expect(await edit(maker, kitId, "Walk far")).toEqual({ ok: true });
		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("can be sent and taken back only so often in a day, and the words aren't read past that", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);
		const sendAndTakeBack = async (left: number): Promise<void> => {
			expect(await submit(maker, kitId)).toEqual({ ok: true });
			await maker.t.mutation(api.kits.review.takeBack, { kitId });
			if (left > 1) {
				await sendAndTakeBack(left - 1);
			}
		};
		await sendAndTakeBack(10);
		const read = care.asked.length;

		expect(await submit(maker, kitId)).toEqual({ code: "too_many", ok: false });
		expect(care.asked).toHaveLength(read);
		expect(await reviews(maker)).toHaveLength(10);

		vi.setSystemTime(NOW + 25 * 3_600_000);
		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("outlives its maker's own copy once taken back, since staff may have read it", async () => {
		const { maker } = await setUp();
		const { kitId } = await submitted(maker);
		await maker.t.mutation(api.kits.review.takeBack, { kitId });
		const install = await maker.root.run((ctx) =>
			ctx.db.query("kit_installs").first()
		);

		await maker.t.mutation(api.kits.install.uninstall, {
			installId: install?._id as Id<"kit_installs">,
		});
		await settle(maker);

		expect(await kitDoc(maker, kitId)).toMatchObject({ submittedAt: NOW });
		expect(await reviews(maker)).toMatchObject([{ state: "taken_back" }]);
	});

	it("keeps an open link as it was: the first name, unchecked, no campus", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		const link = await maker.t.action(api.kits.share.link, {
			firstName: "Efua",
			kitId,
		});
		await submit(maker, kitId, {
			credit: { campus: "KNUST", firstName: "Ama" },
		});

		const shareId = link.ok ? link.url.split("/").pop() : "";
		expect(await pageOf(other, { shareId })).toMatchObject({
			kind: "link_only",
			kit: { maker: { credit: { firstName: "Efua", kind: "person" } } },
		});
	});
});

describe("erasing a maker", () => {
	const wipe = async (u: SeededUser) => {
		await u.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: u.profileId,
		});
		await settle(u);
	};
	const purge = async (u: SeededUser) => {
		await u.root.run((ctx) =>
			ctx.db.patch("users", u.userId, { accountStatus: "purging" })
		);
		await u.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: u.userId,
		});
		await settle(u);
	};
	const left = (u: SeededUser) =>
		u.root.run(async (ctx) => ({
			kits: (await ctx.db.query("kits").collect()).length,
			notices: (await ctx.db.query("kit_notices").collect()).length,
			reviews: (await ctx.db.query("kit_reviews").collect()).length,
			standing: (await ctx.db.query("kit_maker_standing").collect()).length,
			versions: (await ctx.db.query("kit_versions").collect()).length,
		}));

	it.each([
		["a data wipe", wipe],
		["account deletion", purge],
	])(
		"%s calls off a waiting review, forgets one taken back, and takes the kit with them",
		async (_, erase) => {
			const { maker } = await setUp();
			const { kitId } = await submitted(maker);
			await maker.t.mutation(api.kits.review.takeBack, { kitId });
			await submit(maker, kitId);

			await erase(maker);

			expect(await left(maker)).toEqual({
				kits: 0,
				notices: 0,
				reviews: 0,
				standing: 0,
				versions: 0,
			});
		}
	);

	it.each([
		["a data wipe", wipe, true],
		["account deletion", purge, false],
	])(
		"%s leaves a decided review as a record of the decision alone",
		async (_, erase, keepsMaker) => {
			const { maker } = await setUp();
			const { reviewId } = await submitted(maker);
			await maker.root.run(async (ctx) => {
				const review = await ctx.db.get("kit_reviews", reviewId);
				await ctx.db.patch("kit_reviews", reviewId, {
					decidedAt: NOW,
					decidedBy: "user_admin",
					note: "Efua, take Kofi's name out",
					reason: "names_person",
					rulesVersion: "1",
					state: "changes_asked",
				});
				await ctx.db.patch("kits", review?.kitId as never, {
					pendingReviewId: undefined,
				});
				await ctx.db.insert("kit_maker_standing", {
					emotionalProfileId: maker.profileId,
					pausedAt: NOW,
				});
			});

			await erase(maker);

			const [review, ...more] = await reviews(maker);
			expect(more).toEqual([]);
			expect(review).toMatchObject({
				decidedBy: "user_admin",
				reason: "names_person",
				rulesVersion: "1",
				state: "changes_asked",
			});
			expect(review?.note).toBeUndefined();
			expect(review?.credit).toBeUndefined();
			expect(review?.makerUserId !== undefined).toBe(keepsMaker);
			expect(await left(maker)).toMatchObject({
				// With the version it was about, for staff to open.
				kits: 1,
				standing: keepsMaker ? 1 : 0,
				versions: 1,
			});
		}
	);
});
