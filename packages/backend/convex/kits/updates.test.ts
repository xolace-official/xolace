// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { ERROR_CODES } from "../lib/shared";
import { itemKey as laneKey } from "../memory/items";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { KIT_VERSIONS_MAX } from "./make";
import type { MadeItem } from "./validators";

/**
 * A kit its maker changes (#1243): the new version, who is offered it and when,
 * what taking it does to each item of a copy, and a person's own words on one.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
const captured = vi.hoisted(() => [] as string[]);
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, { event }: { event: string }) => {
			captured.push(event);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
/** What the model reads; it flags nothing. */
const asked = vi.hoisted(() => [] as string[]);
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { messages: { content: string }[] }) => {
				asked.push(args.messages[0]?.content ?? "");
				return Promise.resolve({
					content: [{ text: JSON.stringify({ flagged: [] }), type: "text" }],
					id: `msg_${asked.length}`,
					usage: { input_tokens: 500, output_tokens: 20 },
				});
			},
		},
	}),
}));
/** The safety check before a link goes out: it refuses words that hold this. */
const refused = vi.hoisted(() => ({ word: "" }));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: (parts: string[]) =>
		Promise.resolve({
			kind:
				refused.word && parts.join(" ").includes(refused.word)
					? "content"
					: "pass",
		}),
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const NOW = Date.UTC(2026, 11, 22, 15);
const LOUD = "When it all gets loud";
const DEVICE = { onDevice: true as const };

beforeEach(() => {
	asked.length = 0;
	captured.length = 0;
	refused.word = "";
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const plain = (name: string, more: Partial<MadeItem> = {}): MadeItem =>
	({
		draftedBy: "maker",
		howToTell: "",
		kind: "plain",
		name,
		steps: [],
		whenToUse: LOUD,
		...more,
	}) as MadeItem;

const WORDS = { coverKey: "ember", forWhen: "Exam week", name: "Exam night" };

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

/** A maker with a kit of `items`, and a friend who may add it. */
async function setUp(items: MadeItem[]) {
	const maker = await asNewUser();
	const friend = await asNewUser(2, maker.root);
	maker.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	await maker.root.run((ctx) =>
		ctx.db.insert("kit_needs", {
			active: true,
			label: "Exams",
			order: 0,
			slug: "exams",
			updatedAt: NOW,
			updatedBy: "test",
		})
	);
	const made = await maker.t.mutation(api.kits.make.save, {
		...WORDS,
		from: "scratch",
		items,
		needs: ["exams"],
		prompted: false,
		todayStartsAt: NOW,
	});
	if (!made.ok) {
		throw new Error(made.code);
	}
	return { friend, kitId: made.kitId, maker, makersInstall: made.installId };
}

async function send(maker: SeededUser, kitId: Id<"kits">) {
	const sent = await maker.t.action(api.kits.share.link, {
		firstName: "Efua",
		kitId,
	});
	if (!sent.ok) {
		throw new Error(sent.code);
	}
	return sent.url.split("/").at(-1) ?? "";
}

async function add(u: SeededUser, shareId: string) {
	const added = await u.t.mutation(api.kits.install.add, {
		acknowledgedUnreviewed: true,
		shareId,
		source: "link_in_app",
	});
	if (!added.ok) {
		throw new Error(added.code);
	}
	return added.installId;
}

/** The kit's items as its maker starts editing them, and the version they're from. */
async function startEditing(maker: SeededUser, kitId: Id<"kits">) {
	const draft = await maker.t.query(api.kits.make.editing, { kitId, now: NOW });
	if (!draft) {
		throw new Error("not theirs to edit");
	}
	const items = draft.items
		.filter((item) => item.picked)
		.map(({ key: _, picked: __, ...item }) => item as MadeItem);
	return { items, versionId: draft.versionId };
}

const editing = async (maker: SeededUser, kitId: Id<"kits">) =>
	(await startEditing(maker, kitId)).items;

/** Saves the kit with `change` made to its items, and any of its own words. */
async function edit(
	maker: SeededUser,
	kitId: Id<"kits">,
	change: (items: MadeItem[]) => MadeItem[],
	words: Partial<typeof WORDS> = {}
) {
	const { items, versionId } = await startEditing(maker, kitId);
	expect(
		await maker.t.mutation(api.kits.make.saveVersion, {
			...WORDS,
			...words,
			items: change(items),
			kitId,
			versionId,
		})
	).toEqual({ ok: true });
}

/** One item's words changed, the rest as they were. */
const reword =
	(name: string, more: Partial<MadeItem>) =>
	(items: MadeItem[]): MadeItem[] =>
		items.map((item) =>
			item.name === name ? ({ ...item, ...more } as MadeItem) : item
		);

async function page(
	u: SeededUser,
	at: { kitId?: Id<"kits">; shareId?: string }
) {
	const shown = await u.t.query(api.kits.page.get, { ...at, now: NOW });
	if (shown.kind === "closed") {
		throw new Error("closed");
	}
	return shown;
}

const names = async (...args: Parameters<typeof page>) =>
	(await page(...args)).kit.items.map((i) => i.name);

/** An item of their copy, by the name it shows. */
async function held(u: SeededUser, kitId: Id<"kits">, name: string) {
	const { installed, kit } = await page(u, { kitId });
	const itemKey = kit.items.find((i) => i.name === name)?.itemKey;
	const tool = installed?.tools.find((t) => t.itemKey === itemKey);
	if (!(itemKey && tool)) {
		throw new Error(`doesn't hold ${name}`);
	}
	return tool;
}

/** Every version of a tool chain, oldest first. */
const chain = (u: SeededUser, toolId: Id<"memory_items">) =>
	u.root.run(async (ctx) => {
		const root = await ctx.db.get("memory_items", toolId);
		const later = await ctx.db
			.query("memory_items")
			.withIndex("by_chainId", (q) => q.eq("chainId", toolId))
			.collect();
		return root ? [root, ...later] : later;
	});

const summary = (u: SeededUser, installId: Id<"kit_installs">) =>
	u.t.query(api.kits.install.updateSummary, { installId });

/** What the summary says of each item, by name. */
const news = async (u: SeededUser, installId: Id<"kit_installs">) =>
	Object.fromEntries(
		(await summary(u, installId))?.items.map(({ change, item }) => [
			item.name,
			change,
		]) ?? []
	);

const update = (
	u: SeededUser,
	installId: Id<"kit_installs">,
	version: number,
	makersFor?: string[]
) =>
	u.t.mutation(api.kits.install.applyUpdate, {
		acknowledgedUnreviewed: true,
		installId,
		makersFor,
		version,
	});

const badge = async (u: SeededUser) =>
	(await u.t.query(api.kits.mine.list, {}))?.installed.map(
		(row) => row.update === true
	);

const correct = (
	u: SeededUser,
	itemId: Id<"memory_items">,
	text: string,
	tool?: { howToTell?: string; steps?: string[]; whenToUse?: string }
) => u.t.mutation(api.memory.remember.correct, { itemId, text, tool });

/** A tool of their own, as Xolace learned it. */
const ownTool = (u: SeededUser, name: string) =>
	u.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: NOW,
			emotionalProfileId: u.profileId,
			importance: 0.7,
			lastSeenAt: NOW,
			latest: true,
			origin: "stated",
			sightings: 1,
			source: { kind: "user" },
			status: "confirmed",
			text: name,
			tool: { name, steps: [], whenToUse: LOUD },
			type: "tool",
			version: 1,
		})
	);

const THREE = [plain("Walk"), plain("Call home"), plain("Make tea")];

describe("a new version of a link-only kit", () => {
	it("is live for its maker at once, and nobody else's until they send it", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const shareId = await send(maker, kitId);
		const installId = await add(friend, shareId);
		// The team re-tags needs on the kit itself: an edit leaves them be.
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { needs: ["exams", "sleep"] })
		);
		captured.length = 0;

		await edit(maker, kitId, reword("Walk", { name: "Walk further" }), {
			forWhen: "Before a resit",
			name: "Resit night",
		});

		const theirs = await page(maker, { kitId });
		expect(theirs).toMatchObject({
			kit: { forWhen: "Before a resit", name: "Resit night", version: 2 },
			unsent: true,
		});
		expect(theirs.kit.items[0]?.name).toBe("Walk further");
		const { toolId } = await held(maker, kitId, "Walk further");
		expect((await chain(maker, toolId)).map((t) => t.text)).toEqual([
			"Walk",
			"Walk further",
		]);
		expect(await maker.t.query(api.kits.mine.made, {})).toMatchObject([
			{ kit: { name: "Resit night" }, state: "link_only" },
		]);
		const kit = await maker.root.run((ctx) => ctx.db.get("kits", kitId));
		expect(kit?.needs).toEqual(["exams", "sleep"]);

		expect(await names(friend, { shareId })).toContain("Walk");
		expect(await names(friend, { kitId })).toContain("Walk");
		expect(await badge(friend)).toEqual([false]);
		expect(await summary(friend, installId)).toBeNull();
		expect(await update(friend, installId, 2)).toEqual({
			code: "closed",
			ok: false,
		});

		expect(await send(maker, kitId)).toBe(shareId);
		expect((await page(maker, { kitId })).unsent).toBeUndefined();
		expect(await badge(friend)).toEqual([true]);
		expect(await news(friend, installId)).toEqual({
			"Walk further": "changed",
		});
		// Their copy waits for their yes, and says it's unchecked each time.
		expect(await names(friend, { kitId })).toContain("Walk");
		expect(
			await friend.t.mutation(api.kits.install.applyUpdate, {
				installId,
				version: 2,
			})
		).toEqual({ code: "needs_acknowledgement", ok: false });

		expect(await update(friend, installId, 2)).toEqual({ ok: true });
		expect(await page(friend, { kitId })).toMatchObject({
			kit: { forWhen: "Before a resit", name: "Resit night", version: 2 },
		});
		expect(await badge(friend)).toEqual([false]);
		// No push, and nothing measured (#1223).
		expect(captured).toEqual([]);
		const notices = await friend.root.run((ctx) =>
			ctx.db.query("kit_notices").collect()
		);
		expect(notices).toEqual([]);
	});

	it("offers only the newest one sent, and none once the link they came by closes", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		await edit(maker, kitId, reword("Walk", { name: "Walk two" }));
		await send(maker, kitId);
		await edit(maker, kitId, reword("Walk two", { name: "Walk three" }));
		await send(maker, kitId);

		expect(await summary(friend, installId)).toMatchObject({ version: 3 });
		// The summary they looked at was the one before.
		expect(await update(friend, installId, 2)).toEqual({
			code: "unavailable",
			ok: false,
		});
		expect(await names(friend, { kitId })).toContain("Walk");

		await maker.t.mutation(api.kits.share.stop, { kitId });
		expect(await badge(friend)).toEqual([false]);
		expect(await summary(friend, installId)).toBeNull();
	});

	it("reads as nothing to update for a link whose install id is no id", async () => {
		const { friend, kitId } = await setUp(THREE);
		for (const installId of ["junk", "", kitId]) {
			expect(
				await friend.t.query(api.kits.install.updateSummary, { installId })
			).toBeNull();
		}
	});

	it("isn't made for the same words, someone else's kit or one taken down", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		await add(friend, await send(maker, kitId));
		await edit(maker, kitId, (items) => items);
		expect((await page(maker, { kitId })).kit.version).toBe(1);

		const { versionId } = await startEditing(maker, kitId);
		const args = { ...WORDS, items: THREE, kitId, versionId };
		const closed = { code: "closed", ok: false };
		expect(await friend.t.mutation(api.kits.make.saveVersion, args)).toEqual(
			closed
		);
		expect(
			await friend.t.query(api.kits.make.editing, { kitId, now: NOW })
		).toBeNull();
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { listedAt: NOW, shelf: "taken_down" })
		);
		expect(await maker.t.mutation(api.kits.make.saveVersion, args)).toEqual(
			closed
		);
	});

	it("isn't made from an older version than the one saved since, on another phone", async () => {
		const { kitId, maker } = await setUp(THREE);
		const { items, versionId } = await startEditing(maker, kitId);
		const save = (to: MadeItem[]) =>
			maker.t.mutation(api.kits.make.saveVersion, {
				...WORDS,
				items: to,
				kitId,
				versionId,
			});
		const further = reword("Walk", { name: "Walk further" })(items);
		expect(await save(further)).toEqual({ ok: true });

		expect(
			await save(reword("Make tea", { name: "Make cocoa" })(items))
		).toEqual({ code: "changed", ok: false });
		const { kit } = await page(maker, { kitId });
		expect(kit.version).toBe(2);
		expect(kit.items.map((i) => i.name)).toEqual([
			"Walk further",
			"Call home",
			"Make tea",
		]);
		// The same words sent again are already saved, so there's nothing to refuse.
		expect(await save(further)).toEqual({ ok: true });
		expect((await page(maker, { kitId })).kit.version).toBe(2);
	});

	it("stops at the most versions a kit may have, and at a day's saves", async () => {
		const { kitId, maker } = await setUp(THREE);
		const save = async (name: string) => {
			const { items, versionId } = await startEditing(maker, kitId);
			return await maker.t.mutation(api.kits.make.saveVersion, {
				...WORDS,
				items: reword(items[0]?.name ?? "", { name })(items),
				kitId,
				versionId,
			});
		};
		// A day's worth, on top of the first: every one a version.
		for (let n = 0; n < 60; n += 1) {
			expect(await save(`Walk ${n}`)).toEqual({ ok: true });
		}
		expect(await save("Walk on")).toEqual({ code: "too_many", ok: false });
		expect((await page(maker, { kitId })).kit.version).toBe(61);

		vi.setSystemTime(NOW + 25 * 60 * 60 * 1000);
		await maker.root.run(async (ctx) => {
			const kit = await ctx.db.get("kits", kitId);
			if (kit?.liveVersionId) {
				await ctx.db.patch("kit_versions", kit.liveVersionId, {
					number: KIT_VERSIONS_MAX,
				});
			}
		});
		expect(await save("Walk on")).toEqual({ code: "full", ok: false });
		// Refused for being full spends none of the day's saves.
		await maker.root.run(async (ctx) => {
			const kit = await ctx.db.get("kits", kitId);
			if (kit?.liveVersionId) {
				await ctx.db.patch("kit_versions", kit.liveVersionId, {
					number: KIT_VERSIONS_MAX - 1,
				});
			}
		});
		expect(await save("Walk on")).toEqual({ ok: true });
	});

	it("leaves a tool of the maker's own as it is, and keeps in their copy what they took out", async () => {
		const maker = await asNewUser();
		maker.root.registerComponent(
			"rateLimiter",
			rateLimiterSchema,
			rateLimiterModules
		);
		const own = await ownTool(maker, "Call Kofi");
		await maker.root.run((ctx) =>
			ctx.db.insert("kit_needs", {
				active: true,
				label: "Exams",
				order: 0,
				slug: "exams",
				updatedAt: NOW,
				updatedBy: "test",
			})
		);
		const made = await maker.t.mutation(api.kits.make.save, {
			...WORDS,
			from: "tools",
			items: [plain("Call a friend", { toolId: own }), ...THREE],
			needs: ["exams"],
			prompted: false,
			todayStartsAt: NOW,
		});
		if (!made.ok) {
			throw new Error(made.code);
		}
		const { kitId } = made;
		const tea = await held(maker, kitId, "Make tea");
		// The words it has for others, never their own tool's.
		expect((await editing(maker, kitId)).map((i) => i.name)).not.toContain(
			"Call Kofi"
		);

		await edit(maker, kitId, (items) =>
			reword("Call a friend", { name: "Ring a friend" })(items).filter(
				(item) => item.name !== "Make tea"
			)
		);
		await settle(maker);

		expect((await chain(maker, own)).map((t) => t.text)).toEqual(["Call Kofi"]);
		expect(await held(maker, kitId, "Ring a friend")).toMatchObject({
			toolId: own,
		});
		expect(await names(maker, { kitId })).toEqual([
			"Ring a friend",
			"Walk",
			"Call home",
			"Make tea",
		]);
		expect(await held(maker, kitId, "Make tea")).toMatchObject({
			dropped: true,
			toolId: tea.toolId,
		});
		expect((await chain(maker, tea.toolId)).map((t) => t.text)).toEqual([
			"Make tea",
		]);

		// Taken out, their own tool is offered again; put back, they have it once.
		const offered = async () =>
			(
				await maker.t.query(api.kits.make.editing, { kitId, now: NOW })
			)?.items.filter((item) => item.toolId === own);
		expect(await offered()).toEqual([]);
		await edit(maker, kitId, (items) => [
			...items.filter((item) => item.name !== "Ring a friend"),
			plain("Stretch"),
		]);
		expect(await held(maker, kitId, "Ring a friend")).toMatchObject({
			dropped: true,
			toolId: own,
		});
		expect(await offered()).toMatchObject([{ picked: false }]);
		await edit(maker, kitId, (items) => [
			...items,
			plain("Call a friend", { toolId: own }),
		]);
		const { installed } = await page(maker, { kitId });
		const standFor = installed?.tools.filter((t) => t.toolId === own);
		expect(standFor).toHaveLength(1);
		expect(standFor?.[0]?.dropped).toBeUndefined();
	});

	it("never starts from words the maker wrote on their own copy, and leaves those be", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const shareId = await send(maker, kitId);
		await add(friend, shareId);
		const call = await held(maker, kitId, "Call home");
		await correct(maker, call.toolId, "Call Kofi");

		expect((await editing(maker, kitId)).map((i) => i.name)).toEqual([
			"Walk",
			"Call home",
			"Make tea",
		]);
		await edit(maker, kitId, reword("Walk", { name: "Walk further" }));
		await send(maker, kitId);
		expect(await names(friend, { shareId })).toEqual([
			"Walk further",
			"Call home",
			"Make tea",
		]);
		expect(asked.join("\n")).not.toContain("Kofi");
		expect(await names(maker, { kitId })).toEqual([
			"Walk further",
			"Call Kofi",
			"Make tea",
		]);
		expect((await held(maker, kitId, "Call Kofi")).edited).toBe(true);

		// Doing something else isn't new words; new words in the kit are theirs too.
		await edit(
			maker,
			kitId,
			reword("Call home", { action: { kind: "timer", minutes: 5 } } as object)
		);
		expect((await held(maker, kitId, "Call Kofi")).edited).toBe(true);
		await edit(maker, kitId, reword("Call home", { name: "Call someone" }));
		const now = await held(maker, kitId, "Call someone");
		expect(now.edited).toBeUndefined();
		expect(now.toolId).toBe(call.toolId);
	});

	it("can be made by a maker who removed their own copy", async () => {
		const { friend, kitId, maker, makersInstall } = await setUp(THREE);
		const own = await ownTool(maker, "Call Kofi");
		const installId = await add(friend, await send(maker, kitId));
		await maker.t.mutation(api.kits.install.uninstall, {
			installId: makersInstall,
		});
		await settle(maker);
		const shown = await page(maker, { kitId });
		expect(shown.installed).toBeUndefined();
		expect(shown.canEdit).toBe(true);

		// Added, taken out and put back: the kit keeps which item it is once.
		await edit(maker, kitId, (items) => [
			...items,
			plain("Call a friend", { toolId: own }),
		]);
		await edit(maker, kitId, (items) =>
			items.filter((item) => item.name !== "Call a friend")
		);
		await edit(maker, kitId, (items) => [
			...reword("Walk", { name: "Walk further" })(items),
			plain("Call a friend", { toolId: own }),
		]);
		const kit = await maker.root.run((ctx) => ctx.db.get("kits", kitId));
		expect(kit?.makerTools?.map((t) => t.toolId)).toEqual([own]);
		expect((await page(maker, { kitId })).installed).toBeUndefined();
		await send(maker, kitId);
		expect(await news(friend, installId)).toEqual({
			"Call a friend": "new",
			"Walk further": "changed",
		});

		// Already in the kit, so it isn't offered; added back, it's still their tool.
		const draft = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		expect(draft?.items.some((item) => item.toolId === own)).toBe(false);
		await maker.t.mutation(api.kits.install.add, { kitId, source: "shelf" });
		expect((await held(maker, kitId, "Call a friend")).toolId).toBe(own);
	});

	it("keeps what its maker kept over Xolace's wording only with the words it was about", async () => {
		const keptFlags = ["names_person" as const];
		const { kitId, maker } = await setUp([
			plain("Call Kofi", { keptFlags }),
			plain("Text Ama", { keptFlags }),
			plain("Walk"),
		]);
		// A client that sends flags with every item, whatever it now says.
		await edit(maker, kitId, (items) =>
			[
				...reword("Call Kofi", { name: "Call a friend" })(items),
				plain("Stretch"),
			].map((item) => ({ ...item, keptFlags }))
		);
		const live = await maker.root.run(async (ctx) => {
			const kit = await ctx.db.get("kits", kitId);
			return (
				kit?.liveVersionId && ctx.db.get("kit_versions", kit.liveVersionId)
			);
		});
		expect(live?.items.map((i) => [i.name, i.keptFlags])).toEqual([
			["Call a friend", undefined],
			["Text Ama", keptFlags],
			["Walk", undefined],
			["Stretch", undefined],
		]);
	});

	it("stays home when its words don't pass the check, and the link opens the last one that did", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const shareId = await send(maker, kitId);
		const installId = await add(friend, shareId);
		refused.word = "poison";
		await edit(maker, kitId, reword("Walk", { name: "Walk with poison" }));
		expect(await maker.t.action(api.kits.share.link, { kitId })).toEqual({
			code: "content",
			ok: false,
		});
		expect(await names(friend, { shareId })).toEqual([
			"Walk",
			"Call home",
			"Make tea",
		]);
		expect(await badge(friend)).toEqual([false]);
		expect(await summary(friend, installId)).toBeNull();
		expect((await page(maker, { kitId })).unsent).toBe(true);
	});

	it("asks again before a piece it adds goes out, and holds nothing back after", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const shareId = await send(maker, kitId);
		const installId = await add(friend, shareId);
		const contentKey = await maker.root.run((ctx) =>
			ctx.db.insert("pieces", {
				audioKey: "pieces/one.mp3",
				description: "for a loud night",
				emotionalProfileId: maker.profileId,
				instrumental: true,
				lengthS: 60,
				modelId: "music_v1",
				origin: "kit",
				price: 100,
				requestedAt: NOW,
				requestId: "one",
				state: "ready",
			})
		);
		await edit(maker, kitId, (items) => [
			...items,
			plain("My calm one", { contentKey, kind: "piece" } as object),
		]);
		expect(await maker.t.action(api.kits.share.link, { kitId })).toMatchObject({
			ask: { piece: true },
			code: "ask",
		});
		expect(await names(friend, { shareId })).not.toContain("My calm one");
		expect(await badge(friend)).toEqual([false]);

		expect(
			await maker.t.action(api.kits.share.link, { agreedPiece: true, kitId })
		).toMatchObject({ ok: true });
		expect(await news(friend, installId)).toEqual({ "My calm one": "new" });
		expect(await update(friend, installId, 2)).toEqual({ ok: true });
		expect(await names(friend, { kitId })).toContain("My calm one");
	});
});

describe("taking an update", () => {
	it("merges item by item", async () => {
		const { friend, kitId, maker } = await setUp([
			plain("Walk"),
			plain("Call home"),
			plain("Make tea"),
			plain("Breathe", { action: { kind: "timer", minutes: 5 } } as object),
			plain("Text someone", {
				action: { kind: "reach_out", slot: "a friend" },
			} as object),
			plain("Stretch"),
			plain("Vent it", { kind: "vent" }),
		]);
		const shareId = await send(maker, kitId);
		const installId = await add(friend, shareId);
		const walk = await held(friend, kitId, "Walk");
		const call = await held(friend, kitId, "Call home");
		const tea = await held(friend, kitId, "Make tea");
		const breathe = await held(friend, kitId, "Breathe");
		const text = await held(friend, kitId, "Text someone");
		const stretch = await held(friend, kitId, "Stretch");
		const vent = await held(friend, kitId, "Vent it");
		await friend.root.run(async (ctx) => {
			await ctx.db.patch("memory_items", walk.toolId, {
				importance: 0.9,
				usedAt: NOW - 1,
			});
			await ctx.db.patch("kit_installs", installId, { remixNoted: true });
		});
		await correct(friend, call.toolId, "Call Ama");
		await friend.t.mutation(api.kits.install.setTimer, {
			installId,
			itemKey: breathe.itemKey,
			minutes: 12,
		});
		await friend.t.mutation(api.kits.install.setReachOut, {
			fill: DEVICE,
			installId,
			itemKey: text.itemKey,
		});
		await friend.t.mutation(api.kits.install.removeItem, {
			installId,
			itemKey: stretch.itemKey,
		});
		await settle(friend);

		await edit(maker, kitId, (items) => [
			...items
				.filter((item) => item.name !== "Make tea")
				.map((item): MadeItem => {
					switch (item.name) {
						case "Breathe":
							return {
								...item,
								action: { kind: "timer", minutes: 8 },
							} as MadeItem;
						case "Text someone":
							return {
								...item,
								action: { kind: "reach_out", slot: "a cousin" },
							} as MadeItem;
						case "Vent it":
							// It opens something else now: another item, whatever key it's sent with.
							return { ...item, kind: "reflection" } as MadeItem;
						default:
							return { ...item, name: `${item.name}, slowly` };
					}
				}),
			plain("Sleep on it"),
		]);
		await send(maker, kitId);

		const said = await summary(friend, installId);
		expect(said?.items.map(({ change, item }) => [item.name, change])).toEqual([
			["Walk, slowly", "changed"],
			["Call home, slowly", "edited"],
			["Breathe", "changed"],
			["Text someone", "changed"],
			["Vent it", "new"],
			["Sleep on it", "new"],
			["Make tea", "dropped"],
			["Vent it", "dropped"],
		]);
		expect(said?.linkOnly).toBe(true);

		expect(await update(friend, installId, 2)).toEqual({ ok: true });
		await settle(friend);

		expect(await names(friend, { kitId })).toEqual([
			"Walk, slowly",
			"Call Ama",
			"Breathe",
			"Text someone",
			// Removed: listed so it can be added back.
			"Stretch, slowly",
			"Vent it",
			"Sleep on it",
			"Make tea",
			"Vent it",
		]);
		const { installed } = await page(friend, { kitId });
		expect(installed?.removed).toEqual([stretch.itemKey]);
		const toolOf = (key: string) =>
			installed?.tools.find((t) => t.itemKey === key);
		expect(toolOf(breathe.itemKey)?.timerMinutes).toBe(12);
		expect(toolOf(text.itemKey)?.reachOut).toEqual({ kind: "on_device" });
		expect(toolOf(call.itemKey)?.edited).toBe(true);
		expect(toolOf(tea.itemKey)?.dropped).toBe(true);
		expect(toolOf(vent.itemKey)?.dropped).toBe(true);
		expect(toolOf(walk.itemKey)?.dropped).toBeUndefined();

		// The maker's words, with everything the tool had earned.
		const [first, second, ...none] = await chain(friend, walk.toolId);
		expect(none).toEqual([]);
		expect(first?.latest).toBe(false);
		expect(second).toMatchObject({
			fromKit: true,
			importance: 0.9,
			latest: true,
			source: { installId, itemKey: walk.itemKey, kind: "kit", version: 2 },
			text: "Walk, slowly",
			usedAt: NOW - 1,
		});
		// Found by its new words alone.
		const lane = [...store.values()].filter(
			(entry) => entry.namespace === friend.profileId
		);
		expect(lane.map((entry) => entry.key)).toContain(
			laneKey(second?._id ?? walk.toolId)
		);
		expect(lane.map((entry) => entry.key)).not.toContain(laneKey(walk.toolId));

		const install = await friend.root.run((ctx) =>
			ctx.db.get("kit_installs", installId)
		);
		expect(install).toMatchObject({ remixNoted: true, source: "link_in_app" });
		expect(install?.linkId).toBeDefined();

		// What they keep past the kit isn't dropped twice.
		await edit(maker, kitId, reword("Sleep on it", { name: "Sleep" }));
		await send(maker, kitId);
		expect(await news(friend, installId)).toEqual({ Sleep: "changed" });
	});

	it("drops their minutes or person only once the item can't hold them", async () => {
		const { friend, kitId, maker } = await setUp([
			plain("Breathe", { action: { kind: "timer", minutes: 5 } } as object),
			...THREE,
		]);
		const installId = await add(friend, await send(maker, kitId));
		const { itemKey } = await held(friend, kitId, "Breathe");
		await friend.t.mutation(api.kits.install.setTimer, {
			installId,
			itemKey,
			minutes: 12,
		});
		await edit(maker, kitId, reword("Breathe", { action: undefined }));
		await send(maker, kitId);
		await update(friend, installId, 2);
		expect((await held(friend, kitId, "Breathe")).timerMinutes).toBeUndefined();
	});

	it("says when an item they edited does something else after, though their words stay", async () => {
		const timer = (minutes: number) =>
			({ action: { kind: "timer", minutes } }) as object;
		const { friend, kitId, maker } = await setUp([
			plain("Breathe", timer(5)),
			plain("Sit", timer(5)),
			plain("Rest", timer(5)),
			plain("Text", { action: { kind: "reach_out", slot: "a pal" } } as object),
			plain("Walk"),
		]);
		const installId = await add(friend, await send(maker, kitId));
		for (const name of ["Breathe", "Sit", "Rest", "Text", "Walk"]) {
			const { itemKey, toolId } = await held(friend, kitId, name);
			await correct(friend, toolId, `My ${name}`);
			if (name === "Breathe" || name === "Sit") {
				await friend.t.mutation(api.kits.install.setTimer, {
					installId,
					itemKey,
					minutes: 12,
				});
			}
		}
		await edit(maker, kitId, (items) =>
			items.map((item) => {
				switch (item.name) {
					case "Breathe":
					case "Text":
						return { ...item, action: undefined } as MadeItem;
					case "Sit":
					case "Rest":
						return { ...item, ...timer(8) } as MadeItem;
					default:
						return { ...item, whenToUse: "Any time" };
				}
			})
		);
		await send(maker, kitId);

		const said = await summary(friend, installId);
		expect(
			said?.items.map(({ change, item, takes }) => [item.name, change, takes])
		).toEqual([
			["Breathe", "edited", "no_timer"],
			// Still a timer, and they set their own minutes: those stay.
			["Sit", "edited", undefined],
			["Rest", "edited", "new"],
			["Text", "edited", "no_reach_out"],
			["Walk", "edited", undefined],
		]);
		await update(friend, installId, 2);
		const theirs = await held(friend, kitId, "My Breathe");
		expect(theirs.timerMinutes).toBeUndefined();
		expect((await held(friend, kitId, "My Sit")).timerMinutes).toBe(12);
	});

	it("gives back an item they removed only while the kit they may take still has it, in the words sent", async () => {
		const { friend, kitId, maker } = await setUp([...THREE, plain("Stretch")]);
		const installId = await add(friend, await send(maker, kitId));
		const walk = await held(friend, kitId, "Walk");
		const tea = await held(friend, kitId, "Make tea");
		for (const { itemKey } of [walk, tea]) {
			await friend.t.mutation(api.kits.install.removeItem, {
				installId,
				itemKey,
			});
		}
		const restore = (itemKey: string) =>
			friend.t.mutation(api.kits.install.restoreItem, {
				acknowledgedUnreviewed: true,
				installId,
				itemKey,
			});
		const removed = async () =>
			(await page(friend, { kitId })).installed?.removed;

		// The maker rewords one and drops the other, and hasn't sent it.
		await edit(maker, kitId, (items) =>
			reword("Walk", { name: "Walk past Kofi's" })(items).filter(
				(item) => item.name !== "Make tea"
			)
		);
		expect(await removed()).toEqual([walk.itemKey, tea.itemKey]);
		expect(await restore(walk.itemKey)).toEqual({ ok: true });
		const back = await held(friend, kitId, "Walk");
		expect((await chain(friend, back.toolId)).map((t) => t.text)).toEqual([
			"Walk",
		]);

		await send(maker, kitId);
		expect(await removed()).toEqual([]);
		expect(await names(friend, { kitId })).not.toContain("Make tea");
		expect(await restore(tea.itemKey)).toEqual({
			code: "unavailable",
			ok: false,
		});
		await update(friend, installId, 2);
		expect(await names(friend, { kitId })).toEqual([
			"Walk past Kofi's",
			"Call home",
			"Stretch",
		]);
	});

	it("keeps their words on an item the update no longer changes, whatever was chosen before", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		const walk = await held(friend, kitId, "Walk");
		await correct(friend, walk.toolId, "Run");
		await edit(maker, kitId, reword("Walk", { name: "Walk further" }));
		await send(maker, kitId);
		expect(await news(friend, installId)).toEqual({ "Walk further": "edited" });

		// Back to the words their copy is from: nothing about it in the summary.
		await edit(maker, kitId, (items) =>
			reword("Make tea", { name: "Make cocoa" })(
				reword("Walk further", { name: "Walk" })(items)
			)
		);
		await send(maker, kitId);
		expect(await news(friend, installId)).toEqual({ "Make cocoa": "changed" });

		expect(await update(friend, installId, 3, [walk.itemKey])).toEqual({
			ok: true,
		});
		expect(await names(friend, { kitId })).toEqual([
			"Run",
			"Call home",
			"Make cocoa",
		]);
	});

	it("takes the maker's version of an edited item when they say so, then or later", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		const walk = await held(friend, kitId, "Walk");
		const call = await held(friend, kitId, "Call home");
		await friend.root.run((ctx) =>
			ctx.db.patch("memory_items", call.toolId, { importance: 0.8 })
		);
		await correct(friend, walk.toolId, "Run");
		await correct(friend, call.toolId, "Call Ama");
		await edit(maker, kitId, (items) =>
			items.map((item) => ({ ...item, whenToUse: "Any time" }))
		);
		await send(maker, kitId);

		await update(friend, installId, 2, [walk.itemKey]);
		expect(await names(friend, { kitId })).toEqual([
			"Walk",
			"Call Ama",
			"Make tea",
		]);
		expect((await held(friend, kitId, "Walk")).edited).toBeUndefined();

		const makers = { installId, itemKey: call.itemKey };
		const use = () =>
			friend.t.mutation(api.kits.install.takeMakersVersion, makers);
		expect(await use()).toEqual({ ok: true });
		expect(await held(friend, kitId, "Call home")).toEqual({
			itemKey: call.itemKey,
			toolId: call.toolId,
		});
		expect((await chain(friend, call.toolId)).at(-1)).toMatchObject({
			importance: 0.8,
			latest: true,
			tool: { name: "Call home", whenToUse: "Any time" },
			version: 3,
		});
		expect(await use()).toEqual({ code: "unavailable", ok: false });
		expect(
			await maker.t.mutation(api.kits.install.takeMakersVersion, makers)
		).toEqual({ code: "closed", ok: false });
	});

	it("leaves an item they added back from the newer version alone, edited or not", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		const { itemKey } = await held(friend, kitId, "Walk");
		const action = { kind: "timer" as const, minutes: 5 };
		await edit(maker, kitId, reword("Walk", { action, name: "Walk further" }));
		const shareId = await send(maker, kitId);
		await friend.t.mutation(api.kits.install.removeItem, {
			installId,
			itemKey,
		});
		await friend.t.mutation(api.kits.install.restoreItem, {
			acknowledgedUnreviewed: true,
			installId,
			itemKey,
		});
		await settle(friend);
		const { toolId } = await held(friend, kitId, "Walk further");
		expect(await news(friend, installId)).toEqual({});

		// In their words, it still does what the newer version's does.
		await correct(friend, toolId, "Run");
		expect((await page(friend, { kitId })).kit.items[0]).toMatchObject({
			action,
			name: "Run",
		});
		// The link opens a version their copy isn't on: the maker's words, unmarked.
		const byLink = await page(friend, { shareId });
		expect(byLink.kit.items[0]?.name).toBe("Walk further");
		expect(byLink.installed?.tools.some((t) => t.edited)).toBe(false);

		await update(friend, installId, 2);
		expect((await chain(friend, toolId)).map((t) => t.text)).toEqual([
			"Walk further",
			"Run",
		]);
		expect(await badge(friend)).toEqual([false]);
		// Their copy is on it now, so the same link shows it as they hold it.
		const theirs = await page(friend, { shareId });
		expect(theirs.kit.items[0]?.name).toBe("Run");
		expect(theirs.installed?.tools[0]?.edited).toBe(true);
	});

	it("can still be made into a kit of their own once it holds more than a kit may", async () => {
		const eight = Array.from({ length: 8 }, (_, i) => plain(`Step ${i}`));
		const { friend, kitId, maker } = await setUp(eight);
		const installId = await add(friend, await send(maker, kitId));
		await edit(maker, kitId, (items) => [...items.slice(1), plain("New one")]);
		await send(maker, kitId);
		await update(friend, installId, 2);

		const drafted = await friend.t.action(api.ai.kits.draft, {
			from: "remix",
			now: NOW,
			remixOfKitId: kitId,
		});
		const started = drafted.ok ? drafted.draft.items : [];
		expect(started.filter((i) => i.picked)).toHaveLength(8);
		expect(started.filter((i) => !i.picked).map((i) => i.name)).toEqual([
			"Step 0",
		]);
	});
});

describe("their own words on a kit item", () => {
	it("stay with the kit they're from", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		const { itemKey, toolId } = await held(friend, kitId, "Walk");

		await correct(friend, toolId, "Run", {
			steps: ["Shoes on", " "],
			whenToUse: "When I feel anxious",
		});
		// The name alone: the rest stays.
		await correct(friend, toolId, "Run home");

		expect((await chain(friend, toolId)).at(-1)).toMatchObject({
			chainId: toolId,
			source: { installId, itemKey, kind: "kit", version: 1 },
			tool: {
				name: "Run home",
				steps: ["Shoes on"],
				whenToUse: "When I feel anxious",
			},
		});
		expect((await held(friend, kitId, "Run home")).edited).toBe(true);
		// Theirs alone: neither the link nor the maker sees it.
		expect(await names(maker, { kitId })).toContain("Walk");

		// The maker's words typed back are the maker's again.
		await correct(friend, toolId, "Walk", { steps: [], whenToUse: LOUD });
		expect((await held(friend, kitId, "Walk")).edited).toBeUndefined();
	});

	it("take the correction an older app sends, of its name alone", async () => {
		const { friend, kitId, maker } = await setUp([
			plain("Walk", { howToTell: "You feel lighter", steps: ["Shoes on"] }),
			...THREE.slice(1),
		]);
		await add(friend, await send(maker, kitId));
		const { toolId } = await held(friend, kitId, "Walk");
		const tool = await ownTool(friend, "Call Ama");
		const fact = await friend.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: NOW,
				emotionalProfileId: friend.profileId,
				importance: 0.7,
				lastSeenAt: NOW,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Their dog is Max.",
				type: "fact",
				version: 1,
			})
		);
		// `use-remember.ts` before kit items could be edited: these two, no more.
		const older = (itemId: Id<"memory_items">, text: string) =>
			friend.t.mutation(api.memory.remember.correct, { itemId, text });

		// What Xolace remembers, where it's sent from, lists no kit item.
		const listed = JSON.stringify(
			await friend.t.query(api.memory.remember.list, { now: NOW })
		);
		expect(listed).toContain(fact);
		expect(listed).not.toContain(toolId);

		expect(await older(fact, "Their dog is Rex.")).toBeNull();
		const [was, now] = await chain(friend, fact);
		expect(was).toMatchObject({ latest: false, text: "Their dog is Max." });
		expect(now).toMatchObject({
			latest: true,
			source: { kind: "user" },
			text: "Their dog is Rex.",
		});
		// A tool of their own was never one to correct, and still isn't.
		await expect(older(tool, "Call Ama later")).rejects.toMatchObject({
			data: { code: ERROR_CODES.memoryCorrectionRefused },
		});
		expect(now?.fromKit).toBeUndefined();

		// Sent for a kit item, it's an edit like any other.
		expect(await older(toolId, "Walk with Ama")).toBeNull();
		const [walk, theirs] = await chain(friend, toolId);
		expect(theirs).toMatchObject({
			fromKit: true,
			latest: true,
			source: walk?.source,
			text: "Walk with Ama",
			tool: { ...walk?.tool, name: "Walk with Ama" },
		});
		expect((await held(friend, kitId, "Walk with Ama")).edited).toBe(true);
	});

	it("are refused where memory can't keep them, or the item isn't theirs to change", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		const { itemKey, toolId } = await held(friend, kitId, "Walk");
		await friend.root.run((ctx) =>
			ctx.db.insert("memory_do_not_record", {
				createdAt: NOW,
				emotionalProfileId: friend.profileId,
				text: "Kwame",
			})
		);
		// A length of time isn't an address.
		await correct(maker, (await held(maker, kitId, "Walk")).toolId, "Walk", {
			steps: ["Go for a 20 minute walk"],
		});
		const refusal = (code: string) => ({ data: { code } });

		await expect(
			correct(friend, toolId, "Ring 0244 123 456")
		).rejects.toMatchObject(refusal(ERROR_CODES.memoryCorrectionRefused));
		await expect(
			correct(friend, toolId, "Walk", {
				steps: ["Take a 20 minute walk to 14 Elm Street"],
			})
		).rejects.toMatchObject(refusal(ERROR_CODES.memoryCorrectionRefused));
		await expect(correct(friend, toolId, "  ")).rejects.toMatchObject(
			refusal(ERROR_CODES.memoryCorrectionRefused)
		);
		await expect(
			correct(friend, toolId, "Walk with Kwame")
		).rejects.toMatchObject(refusal(ERROR_CODES.memoryCorrectionNeverLearn));
		await expect(correct(maker, toolId, "Mine now")).rejects.toMatchObject(
			refusal(ERROR_CODES.memoryItemGone)
		);
		await friend.t.mutation(api.kits.install.removeItem, {
			installId,
			itemKey,
		});
		await expect(correct(friend, toolId, "Run")).rejects.toMatchObject(
			refusal(ERROR_CODES.memoryItemGone)
		);
		expect((await chain(friend, toolId)).map((t) => t.text)).toEqual(["Walk"]);
	});

	it("start a kit made from this one only while memory is on, since the draft is read by the model", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		// Xolace reviewed these words since: a link-only kit's never reach the
		// model at all (`remix.test.ts`).
		await maker.root.run(async (ctx) => {
			const copy = await ctx.db.get("kit_installs", installId);
			if (copy) {
				await ctx.db.patch("kit_versions", copy.versionId, { reviewedAt: NOW });
				await ctx.db.patch("kits", kitId, {
					liveVersionId: copy.versionId,
					shelf: "listed",
				});
			}
		});
		const { toolId } = await held(friend, kitId, "Call home");
		await correct(friend, toolId, "Call Kofi");
		const started = async () => {
			asked.length = 0;
			const drafted = await friend.t.action(api.ai.kits.draft, {
				from: "remix",
				now: NOW,
				remixOfKitId: kitId,
			});
			return drafted.ok ? drafted.draft.items.map((i) => i.name) : [];
		};
		expect(await started()).toContain("Call Kofi");

		await friend.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		expect(await started()).toContain("Call home");
		expect(asked).toHaveLength(1);
		expect(asked[0]).not.toContain("Kofi");
		expect(await names(friend, { kitId })).toContain("Call Kofi");
	});

	it("go with the item, every version of them", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		const walk = await held(friend, kitId, "Walk");
		const call = await held(friend, kitId, "Call home");
		await correct(friend, walk.toolId, "Run");
		await correct(friend, call.toolId, "Call Ama");
		await friend.t.mutation(api.kits.install.removeItem, {
			installId,
			itemKey: walk.itemKey,
		});
		await settle(friend);
		expect(await chain(friend, walk.toolId)).toEqual([]);
		const removed = await friend.root.run((ctx) =>
			ctx.db.get("kit_installs", installId)
		);
		expect(
			removed?.items.find((i) => i.itemKey === walk.itemKey)?.userEditedAt
		).toBeUndefined();

		await friend.t.mutation(api.kits.install.uninstall, { installId });
		await settle(friend);
		expect(await chain(friend, call.toolId)).toEqual([]);
	});
});

describe("a version its maker never sent", () => {
	it("goes with a data wipe, and copies of the ones they sent stay", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		await add(friend, await send(maker, kitId));
		await edit(maker, kitId, reword("Walk", { name: "Walk two" }));
		await send(maker, kitId);
		await edit(maker, kitId, reword("Walk two", { name: "Walk with Kofi" }));
		// More unsent ones than one run deletes.
		await maker.root.run(async (ctx) => {
			const kit = await ctx.db.get("kits", kitId);
			const live =
				kit?.liveVersionId &&
				(await ctx.db.get("kit_versions", kit.liveVersionId));
			if (!live) {
				throw new Error("no live version");
			}
			const { _creationTime, _id, ...fields } = live;
			for (let more = 1; more <= 60; more += 1) {
				await ctx.db.insert("kit_versions", {
					...fields,
					number: live.number + more,
				});
			}
		});

		await maker.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: maker.profileId,
		});
		await settle(maker);

		const kept = await maker.root.run(async (ctx) => ({
			kit: await ctx.db.get("kits", kitId),
			versions: await ctx.db.query("kit_versions").collect(),
		}));
		expect(kept.versions.map((v) => v.items[0]?.name)).toEqual([
			"Walk",
			"Walk two",
		]);
		expect(kept.kit?.liveVersionId).toBe(kept.versions[1]?._id);
		expect(await names(friend, { kitId })).toContain("Walk");
	});
});
