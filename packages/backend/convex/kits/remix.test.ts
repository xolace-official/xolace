// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import type { KitItem, MadeItem } from "./validators";

/**
 * Remixing a kit (#1239): what the draft starts from, who it credits, the quiet
 * note to the original's maker, and a maker's piece played by whoever has it.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
const captured = vi.hoisted(
	() => [] as { event: string; properties?: Record<string, unknown> }[]
);
vi.mock("../posthog", () => ({
	posthog: {
		capture: (
			_ctx: unknown,
			args: { event: string; properties?: Record<string, unknown> }
		) => {
			captured.push(args);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../ai/paths/audioTracks", () => ({
	r2: {
		deleteObject: () => Promise.resolve(null),
		getUrl: (key: string) => Promise.resolve(`https://r2.test/${key}`),
	},
}));

const model = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { messages: { content: string }[]; system: string }) => {
				model.calls.push(`${args.system}\n${args.messages[0]?.content}`);
				return Promise.resolve({
					content: [
						{
							text: JSON.stringify({
								cover: "fern",
								flags: [],
								forWhen: "Not theirs",
								name: "My exam night",
								needs: [],
							}),
							type: "text",
						},
					],
					id: `msg_${model.calls.length}`,
					usage: { input_tokens: 900, output_tokens: 200 },
				});
			},
		},
	}),
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const NOW = Date.UTC(2026, 11, 20, 15);

beforeEach(() => {
	captured.length = 0;
	model.calls.length = 0;
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const words = (itemKey: string, name: string) => ({
	draftedBy: "maker" as const,
	howToTell: "",
	itemKey,
	name,
	steps: [],
	whenToUse: "When it all gets loud",
});

/** A piece of `u`'s, titled only by the words it was made from unless `title`. */
const pieceOf = (u: SeededUser, more: Partial<Doc<"pieces">> = {}) =>
	u.root.run((ctx) =>
		ctx.db.insert("pieces", {
			audioKey: "pieces/one.mp3",
			description: "for the night my sister left",
			emotionalProfileId: u.profileId,
			instrumental: true,
			lengthS: 60,
			modelId: "music_v1",
			origin: "kit",
			price: 100,
			requestedAt: NOW,
			requestId: crypto.randomUUID(),
			state: "ready",
			...more,
		})
	);

const MAKER = {
	credit: { campus: "KNUST", firstName: "Efua", kind: "person" as const },
	type: "user",
};

/** Efua's kit on the shelf, with her piece, a note and a vent in it. */
async function listedKit(maker: SeededUser, pieceId: Id<"pieces">) {
	const items: KitItem[] = [
		{
			...words("walk", "Walk it off"),
			action: { kind: "timer", minutes: 10 },
			kind: "plain",
			note: "It got me through my resit",
		},
		{ ...words("tea", "Make tea"), kind: "plain" },
		{ ...words("vent", "Say it to the wall"), kind: "vent" },
		{ ...words("piece", "My calm one"), contentKey: pieceId, kind: "piece" },
	];
	return await maker.root.run(async (ctx) => {
		await ctx.db.insert("kit_needs", {
			active: true,
			label: "Exams",
			order: 0,
			slug: "exams",
			updatedAt: NOW,
			updatedBy: "test",
		});
		const kitId = await ctx.db.insert("kits", {
			coverKey: "ember",
			createdAt: NOW,
			credit: MAKER.credit,
			makerType: "user",
			makerUserId: maker.profileId,
			needs: ["exams"],
			shelf: "listed",
		});
		const liveVersionId = await ctx.db.insert("kit_versions", {
			coverKey: "ember",
			createdAt: NOW,
			forWhen: "The night before an exam",
			items,
			kitId,
			language: "en",
			name: "Exam night",
			needs: ["exams"],
			number: 1,
		});
		await ctx.db.patch("kits", kitId, { liveVersionId });
		return kitId;
	});
}

async function setUp() {
	const maker = await asNewUser();
	const remixer = await asNewUser(2, maker.root);
	maker.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	const pieceId = await pieceOf(maker);
	const kitId = await listedKit(maker, pieceId);
	return { kitId, maker, pieceId, remixer };
}

async function install(u: SeededUser, kitId: Id<"kits">) {
	const added = await u.t.mutation(api.kits.install.add, {
		kitId,
		source: "shelf",
	});
	if (!added.ok) {
		throw new Error("not added");
	}
	return added.installId;
}

const plain = (name: string): MadeItem => ({
	draftedBy: "maker",
	howToTell: "",
	kind: "plain",
	name,
	steps: [],
	whenToUse: "When it all gets loud",
});

const remix = (
	u: SeededUser,
	remixOfKitId: string,
	items: MadeItem[] = [plain("One"), plain("Two"), plain("Three")]
) =>
	u.t.mutation(api.kits.make.save, {
		coverKey: "fern",
		forWhen: "Any night",
		from: "remix",
		items,
		name: "All mine now",
		needs: ["exams"],
		prompted: false,
		remixOfKitId,
		todayStartsAt: NOW,
	});

async function remixed(u: SeededUser, kitId: Id<"kits">) {
	await install(u, kitId);
	const result = await remix(u, kitId);
	if (!result.ok) {
		throw new Error(`not saved: ${result.code}`);
	}
	return result.kitId;
}

describe("drafting a remix", () => {
	it("starts from their copy's items, without the maker's note, piece or a vent's words sent anywhere", async () => {
		const { kitId, remixer } = await setUp();
		const installId = await install(remixer, kitId);
		await remixer.t.mutation(api.kits.install.removeItem, {
			installId,
			itemKey: "tea",
		});

		const result = await remixer.t.action(api.ai.kits.draft, {
			from: "remix",
			remixOfKitId: kitId,
		});

		if (!result.ok) {
			throw new Error("no draft");
		}
		expect(result.draft).toMatchObject({
			coverKey: "ember",
			forWhen: "The night before an exam",
			name: "My exam night",
			needs: ["exams"],
		});
		expect(result.draft.items.map((i) => [i.name, i.picked])).toEqual([
			["Walk it off", true],
			["Make tea", false],
			["Say it to the wall", true],
		]);
		expect(result.draft.items[0]?.action).toEqual({
			kind: "timer",
			minutes: 10,
		});
		expect(JSON.stringify(result)).not.toContain("resit");
		expect(model.calls).toHaveLength(1);
		expect(model.calls[0]).toContain("Walk it off");
		expect(model.calls[0]).not.toContain("Say it to the wall");
		expect(model.calls[0]).not.toContain("resit");
	});

	/** The draft of a remix that sent the model nothing: the original as it is. */
	async function unsentDraft(remixer: SeededUser, kitId: Id<"kits">) {
		const result = await remixer.t.action(api.ai.kits.draft, {
			from: "remix",
			remixOfKitId: kitId,
		});
		if (!result.ok) {
			throw new Error("no draft");
		}
		expect(model.calls).toEqual([]);
		expect(result.wordsChecked).toBe(false);
		expect(result.draft.name).toBe("Exam night");
		expect(result.draft.items.map((i) => [i.name, i.suggestion])).toEqual([
			["Walk it off", undefined],
			["Make tea", undefined],
			["Say it to the wall", undefined],
		]);
	}

	/** A new version of Efua's kit, reviewed for the shelf and live. */
	const reviewedVersion = (maker: SeededUser, kitId: Id<"kits">) =>
		maker.root.run(async (ctx) => {
			const live = await ctx.db
				.query("kit_versions")
				.withIndex("by_kit_and_number", (q) =>
					q.eq("kitId", kitId).eq("number", 1)
				)
				.unique();
			if (!live) {
				throw new Error("no version");
			}
			const { _creationTime, _id, ...first } = live;
			const liveVersionId = await ctx.db.insert("kit_versions", {
				...first,
				items: first.items.map((item) =>
					item.itemKey === "walk" ? { ...item, name: "Walk it out" } : item
				),
				number: 2,
				reviewedAt: NOW,
			});
			await ctx.db.patch("kits", kitId, { liveVersionId });
			return liveVersionId;
		});

	it("sends the model none of a link-only kit's words (#1189)", async () => {
		const { kitId, maker, remixer } = await setUp();
		await install(remixer, kitId);
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "none" })
		);

		await unsentDraft(remixer, kitId);
	});

	it("sends the model none of a version Xolace never reviewed, though a newer one is on the shelf", async () => {
		const { kitId, maker, remixer } = await setUp();
		await install(remixer, kitId);
		await reviewedVersion(maker, kitId);

		await unsentDraft(remixer, kitId);
	});

	it("sends a reviewed version's words, but not an item's they kept from one never reviewed", async () => {
		const { kitId, maker, remixer } = await setUp();
		const installId = await install(remixer, kitId);
		const versionId = await reviewedVersion(maker, kitId);
		// They took version 2 and kept their walk as version 1 had it.
		await remixer.root.run(async (ctx) => {
			const copy = await ctx.db.get("kit_installs", installId);
			await ctx.db.patch("kit_installs", installId, {
				items: (copy?.items ?? []).map((entry) =>
					entry.itemKey === "walk" ? entry : { ...entry, version: 2 }
				),
				version: 2,
				versionId,
			});
		});

		const result = await remixer.t.action(api.ai.kits.draft, {
			from: "remix",
			remixOfKitId: kitId,
		});

		if (!result.ok) {
			throw new Error("no draft");
		}
		expect(result.draft.items.map((i) => i.name)).toEqual([
			"Walk it off",
			"Make tea",
			"Say it to the wall",
		]);
		expect(model.calls).toHaveLength(1);
		expect(model.calls[0]).toContain("Make tea");
		expect(model.calls[0]).not.toContain("Walk it");
	});

	it("is closed for a kit they don't have, or one taken down since", async () => {
		const { kitId, maker, remixer } = await setUp();
		const closed = { code: "closed", ok: false };
		const draft = () =>
			remixer.t.action(api.ai.kits.draft, {
				from: "remix",
				remixOfKitId: kitId,
			});
		expect(await draft()).toEqual(closed);
		expect(await remix(remixer, kitId)).toEqual(closed);

		await install(remixer, kitId);
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "taken_down" })
		);
		expect(await draft()).toEqual(closed);
		expect(await remix(remixer, kitId)).toEqual(closed);
		expect(await maker.t.query(api.kits.notices.list, {})).toEqual([]);
	});
});

describe("a remix's credit", () => {
	it("names the original and its maker on the page and the card, only while it's on the shelf", async () => {
		const { kitId, maker, remixer } = await setUp();
		const mine = await remixed(remixer, kitId);
		const credits = async () => {
			const page = await remixer.t.query(api.kits.page.get, {
				kitId: mine,
				now: NOW,
			});
			const made = await remixer.t.query(api.kits.mine.made, {});
			return [
				page.kind === "shelf" ? page.kit.remixOf : "closed",
				made?.[0]?.kit.remixOf,
			];
		};
		const named = { original: { maker: MAKER, name: "Exam night" } };
		expect(await credits()).toEqual([named, named]);

		for (const shelf of [
			"none",
			"taken_down",
			"withdrawn",
			"delisted",
		] as const) {
			await maker.root.run((ctx) => ctx.db.patch("kits", kitId, { shelf }));
			expect(await credits()).toEqual([{}, {}]);
		}
		expect(
			captured.filter((c) => c.event === "kit_made").map((c) => c.properties)
		).toEqual([{ from: "remix", prompted: false }]);
	});
});

describe("the note to the original's maker", () => {
	it("comes once per person however often they save, says nothing of who, and goes once seen", async () => {
		const { kitId, maker, remixer } = await setUp();
		await remixed(remixer, kitId);
		expect(await remix(remixer, kitId)).toMatchObject({ ok: true });
		const other = await asNewUser(3, maker.root);
		await remixed(other, kitId);

		const notices = await maker.t.query(api.kits.notices.list, {});
		expect(notices).toEqual([
			{
				id: expect.any(String),
				kind: "remixed",
				kitId,
				kitName: "Exam night",
			},
			{
				id: expect.any(String),
				kind: "remixed",
				kitId,
				kitName: "Exam night",
			},
		]);
		expect(await remixer.t.query(api.kits.notices.list, {})).toEqual([]);

		const noticeIds = notices.map((n) => n.id);
		await remixer.t.mutation(api.kits.notices.markSeen, { noticeIds });
		expect(await maker.t.query(api.kits.notices.list, {})).toHaveLength(2);
		await maker.t.mutation(api.kits.notices.markSeen, { noticeIds });
		expect(await maker.t.query(api.kits.notices.list, {})).toEqual([]);

		// Seen, and still not told again by someone who already counted.
		await remix(remixer, kitId);
		expect(await maker.t.query(api.kits.notices.list, {})).toEqual([]);
	});

	it("doesn't come again after they remove the kit and add it back", async () => {
		const { kitId, maker, remixer } = await setUp();
		const installId = await install(remixer, kitId);
		expect(await remix(remixer, kitId)).toMatchObject({ ok: true });
		expect(await maker.t.query(api.kits.notices.list, {})).toHaveLength(1);
		await remixer.t.mutation(api.kits.install.uninstall, { installId });
		await remixer.root.finishAllScheduledFunctions(vi.runAllTimers);

		await remixed(remixer, kitId);
		expect(await maker.t.query(api.kits.notices.list, {})).toHaveLength(1);
	});

	it("doesn't come for a maker's own remix, and the data wipe takes them", async () => {
		const { kitId, maker, remixer } = await setUp();
		await remixed(maker, kitId);
		expect(await maker.t.query(api.kits.notices.list, {})).toEqual([]);

		await remixed(remixer, kitId);
		await maker.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: maker.profileId,
		});
		await maker.root.finishAllScheduledFunctions(vi.runAllTimers);
		const left = await maker.root.run((ctx) =>
			ctx.db.query("kit_notices").collect()
		);
		expect(left).toEqual([]);
	});
});

describe("the maker's piece", () => {
	it("goes in a kit only when it's theirs and ready", async () => {
		const { kitId, pieceId, remixer } = await setUp();
		await install(remixer, kitId);
		const withPiece = (id: Id<"pieces">): MadeItem[] => [
			plain("One"),
			plain("Two"),
			{ ...plain("A tune"), contentKey: id, kind: "piece" } as MadeItem,
		];
		const unavailable = { code: "unavailable", ok: false };

		expect(await remix(remixer, kitId, withPiece(pieceId))).toEqual(
			unavailable
		);
		const making = await pieceOf(remixer, { state: "making" });
		expect(await remix(remixer, kitId, withPiece(making))).toEqual(unavailable);
		const theirs = await pieceOf(remixer);
		expect(await remix(remixer, kitId, withPiece(theirs))).toMatchObject({
			ok: true,
		});
	});

	it("is called what the kit calls it, whatever its maker titles it since", async () => {
		const { kitId, maker, pieceId, remixer } = await setUp();
		const installId = await install(remixer, kitId);
		await maker.root.run((ctx) =>
			ctx.db.patch("pieces", pieceId, { title: "For Kwame" })
		);
		const titled = async (u: SeededUser) =>
			(
				await u.t.query(api.pieces.pieces.listen, {
					kitItem: { installId, itemKey: "piece" },
					pieceId,
				})
			)?.title;

		expect(await titled(remixer)).toBe("My calm one");
		expect(await titled(maker)).toBe("For Kwame");
	});

	it("plays for whoever has the kit, never by the words it was made from, and stops with the kit", async () => {
		const { kitId, maker, pieceId, remixer } = await setUp();
		const installId = await install(remixer, kitId);
		const kitItem = { installId, itemKey: "piece" };
		const open = async (u: SeededUser, item?: typeof kitItem) => [
			await u.t.query(api.pieces.pieces.listen, { kitItem: item, pieceId }),
			await u.t.query(api.pieces.pieces.playable, {
				kitItem: item,
				now: NOW,
				pieceId,
			}),
		];
		const shut = [null, null];

		const [heard, audio] = await open(remixer, kitItem);
		expect(heard).toMatchObject({ isNew: false, title: "My calm one" });
		expect(JSON.stringify(heard)).not.toContain("sister");
		expect(audio).toMatchObject({ url: "https://r2.test/pieces/one.mp3" });

		expect(await open(remixer)).toEqual(shut);
		expect(await open(remixer, { installId, itemKey: "walk" })).toEqual(shut);
		const other = await asNewUser(3, maker.root);
		expect(await open(other, kitItem)).toEqual(shut);
		const notInIt = await pieceOf(maker);
		expect(
			await remixer.t.query(api.pieces.pieces.listen, {
				kitItem,
				pieceId: notInIt,
			})
		).toBeNull();

		vi.stubEnv("KITS_ENABLED", "false");
		expect(await open(remixer, kitItem)).toEqual(shut);
		vi.unstubAllEnvs();
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "taken_down" })
		);
		expect(await open(remixer, kitItem)).toEqual(shut);
	});
});
