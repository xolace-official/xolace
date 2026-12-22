// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { ERROR_CODES } from "../lib/shared";
import { itemKey as laneKey } from "../memory/items";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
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
/** The check before a link goes out finds nothing here: `share.test.ts` tests it. */
vi.mock("../ai/kitWording", async (orig) => ({
	...(await orig<typeof import("../ai/kitWording")>()),
	privateMentions: () => Promise.resolve(0),
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: () => Promise.resolve({ kind: "pass" }),
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const NOW = Date.UTC(2026, 11, 22, 15);
const LOUD = "When it all gets loud";
const DEVICE = { onDevice: true as const };

beforeEach(() => {
	captured.length = 0;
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

/** The kit's items as its maker starts editing them. */
async function editing(maker: SeededUser, kitId: Id<"kits">) {
	const draft = await maker.t.query(api.kits.make.editing, { kitId, now: NOW });
	if (!draft) {
		throw new Error("not theirs to edit");
	}
	return draft.items
		.filter((item) => item.picked)
		.map(({ key: _, picked: __, ...item }) => item as MadeItem);
}

/** Saves the kit with `change` made to its items, and any of its own words. */
async function edit(
	maker: SeededUser,
	kitId: Id<"kits">,
	change: (items: MadeItem[]) => MadeItem[],
	words: Partial<typeof WORDS> = {}
) {
	const items = change(await editing(maker, kitId));
	expect(
		await maker.t.mutation(api.kits.make.saveVersion, {
			...WORDS,
			...words,
			items,
			kitId,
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

	it("isn't made for the same words, someone else's kit or one on the shelf", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		await add(friend, await send(maker, kitId));
		await edit(maker, kitId, (items) => items);
		expect((await page(maker, { kitId })).kit.version).toBe(1);

		const args = { ...WORDS, items: THREE, kitId };
		const closed = { code: "closed", ok: false };
		expect(await friend.t.mutation(api.kits.make.saveVersion, args)).toEqual(
			closed
		);
		expect(
			await friend.t.query(api.kits.make.editing, { kitId, now: NOW })
		).toBeNull();
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { listedAt: NOW, shelf: "listed" })
		);
		expect(await maker.t.mutation(api.kits.make.saveVersion, args)).toEqual(
			closed
		);
	});

	it("leaves a tool of the maker's own as it is, and takes out of their copy what they took out", async () => {
		const maker = await asNewUser();
		const own = await maker.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: NOW,
				emotionalProfileId: maker.profileId,
				importance: 0.7,
				lastSeenAt: NOW,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Call Kofi",
				tool: { name: "Call Kofi", steps: [], whenToUse: LOUD },
				type: "tool",
				version: 1,
			})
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
		]);
		expect(await chain(maker, tea.toolId)).toEqual([]);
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
	it("stay with the kit they're from, through the correction older apps call too", async () => {
		const { friend, kitId, maker } = await setUp(THREE);
		const installId = await add(friend, await send(maker, kitId));
		const { itemKey, toolId } = await held(friend, kitId, "Walk");

		await correct(friend, toolId, "Run", {
			steps: ["Shoes on", " "],
			whenToUse: "When I feel anxious",
		});
		// As an older app sends it: the words alone, and the rest stays.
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
