// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import type { InstallSource, MadeItem } from "./validators";

/**
 * Sharing a kit by link (#1240): what's checked and asked before a link goes
 * out, what a link opens, adding an unchecked kit, and stopping.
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

/** What the wording check answers: the items it flags, by number, or that it's down. */
const model = vi.hoisted(() => ({
	calls: [] as string[],
	flagged: [] as number[] | "down",
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { messages: { content: string }[] }) => {
				model.calls.push(args.messages[0]?.content ?? "");
				return model.flagged === "down"
					? Promise.reject(new Error("model down"))
					: Promise.resolve({
							content: [
								{
									text: JSON.stringify({ flagged: model.flagged }),
									type: "text",
								},
							],
							id: `msg_${model.calls.length}`,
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

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 20, 15);
const SHARE_URL = /^https:\/\/app\.xolaceinc\.com\/kit\/([a-z0-9]{24})$/;

beforeEach(() => {
	model.calls.length = 0;
	model.flagged = [];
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

const plain = (name: string, more: Partial<MadeItem> = {}): MadeItem =>
	({
		draftedBy: "maker",
		howToTell: "",
		kind: "plain",
		name,
		steps: [],
		whenToUse: "When it all gets loud",
		...more,
	}) as MadeItem;

/** A maker, someone they share with, and what a save needs. */
async function setUp() {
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
	return { friend, maker };
}

async function made(
	u: SeededUser,
	items: MadeItem[] = [plain("Walk"), plain("Call Kofi"), plain("Make tea")]
) {
	const result = await u.t.mutation(api.kits.make.save, {
		coverKey: "ember",
		forWhen: "The night before an exam",
		from: "scratch",
		items,
		name: "Exam night",
		needs: ["exams"],
		prompted: false,
		todayStartsAt: NOW,
	});
	if (!result.ok) {
		throw new Error(`not saved: ${result.code}`);
	}
	return result;
}

const share = (
	u: SeededUser,
	kitId: string,
	more: {
		acknowledged?: boolean;
		agreedPiece?: boolean;
		firstName?: string;
	} = {
		firstName: "Efua",
	}
) => u.t.action(api.kits.share.link, { kitId, ...more });

/** The share id of a link that went out. */
async function shared(...args: Parameters<typeof share>) {
	const result = await share(...args);
	const id = result.ok ? SHARE_URL.exec(result.url)?.[1] : undefined;
	if (!id) {
		throw new Error(`no link: ${JSON.stringify(result)}`);
	}
	return id;
}

const open = (u: SeededUser, at: { kitId?: string; shareId?: string }) =>
	u.t.query(api.kits.page.get, { ...at, now: NOW });

const add = (u: SeededUser, shareId: string, acknowledgedUnreviewed = true) =>
	u.t.mutation(api.kits.install.add, {
		acknowledgedUnreviewed,
		shareId,
		source: "link_in_app",
	});

async function added(u: SeededUser, shareId: string) {
	const result = await add(u, shareId);
	if (!result.ok) {
		throw new Error(`not added: ${result.code}`);
	}
	return result.installId;
}

/** A later version of the kit, with its first item changed. */
const revise = (
	u: SeededUser,
	kitId: Id<"kits">,
	first: { contentKey?: string; kind?: "piece"; name: string }
) =>
	u.root.run(async (ctx) => {
		const kit = await ctx.db.get("kits", kitId);
		const live =
			kit?.liveVersionId &&
			(await ctx.db.get("kit_versions", kit.liveVersionId));
		if (!live) {
			throw new Error("no live version");
		}
		const { _creationTime, _id, items, number, ...rest } = live;
		const liveVersionId = await ctx.db.insert("kit_versions", {
			...rest,
			items: items.map((item, at) =>
				at === 0 ? ({ ...item, ...first } as typeof item) : item
			),
			number: number + 1,
		});
		await ctx.db.patch("kits", kitId, { liveVersionId });
	});

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

const names = (page: Awaited<ReturnType<typeof open>>) =>
	page.kind === "closed" ? [] : page.kit.items.map((i) => i.name);

/** Removes their copy's first item and adds it back: the name it comes with. */
async function firstItemAgain(
	u: SeededUser,
	kitId: Id<"kits">,
	installId: Id<"kit_installs">
) {
	const page = await open(u, { kitId });
	const itemKey = page.kind === "closed" ? "" : page.kit.items[0]?.itemKey;
	const item = { installId, itemKey: itemKey ?? "" };
	await u.t.mutation(api.kits.install.removeItem, item);
	await u.t.mutation(api.kits.install.restoreItem, {
		...item,
		acknowledgedUnreviewed: true,
	});
	return names(await open(u, { kitId }))[0];
}

const CLOSED = { kind: "closed" };

describe("a kit's link", () => {
	it("asks for a first name once, then is the same link for every share and version", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);

		expect(await share(maker, kitId, {})).toEqual({
			ask: { firstName: true, flagged: 0, piece: false },
			code: "ask",
			ok: false,
		});
		for (const firstName of ["see xolace.com", "Efua Mensah"]) {
			expect(await share(maker, kitId, { firstName })).toEqual({
				code: "invalid_name",
				ok: false,
			});
		}
		const id = await shared(maker, kitId);
		await revise(maker, kitId, { name: "Walk further" });
		expect(await shared(maker, kitId, {})).toBe(id);

		expect(await open(friend, { shareId: id })).toMatchObject({
			isMaker: false,
			kind: "link_only",
			kit: {
				maker: { credit: { firstName: "Efua", kind: "person" } },
				name: "Exam night",
			},
		});
	});

	it("opens the version its maker last sent, never a newer one that isn't checked and sent yet", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		const id = await shared(maker, kitId);
		await added(friend, id);
		const first = async (at: Parameters<typeof open>[1]) =>
			names(await open(friend, at))[0];

		await revise(maker, kitId, { name: "Walk with Kofi" });
		expect(await first({ shareId: id })).toBe("Walk");
		// Checked, but its maker hasn't said to send those words.
		model.flagged = [3];
		expect(await share(maker, kitId, {})).toMatchObject({ code: "ask" });
		expect(await first({ shareId: id })).toBe("Walk");

		await shared(maker, kitId, { acknowledged: true });
		expect(await first({ shareId: id })).toBe("Walk with Kofi");
		// Their own copy stays the version they added.
		expect(await first({ kitId })).toBe("Walk");
	});

	it("opens nothing for a kit that left the shelf until its maker sends it", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "listed" })
		);
		const id = await shared(friend, kitId, {});
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "none" })
		);
		expect(await open(friend, { shareId: id })).toEqual(CLOSED);
		expect(await shared(maker, kitId)).toBe(id);
		expect(await open(friend, { shareId: id })).toMatchObject({
			kind: "link_only",
		});
	});

	it("goes out for a shelf kit from anyone, with nothing asked, and only from its maker otherwise", async () => {
		const { friend, maker } = await setUp();
		const teamKit = await maker.root.mutation(internal.kits.seed.seedTeamKit, {
			coverKey: "dawn",
			forWhen: "Any night",
			items: [plain("One"), plain("Two"), plain("Three")].map(
				({ howToTell, name, steps, whenToUse }) => ({
					howToTell,
					kind: "plain" as const,
					name,
					steps,
					whenToUse,
				})
			),
			name: "Team kit",
			needs: [{ label: "Exams", slug: "exams" }],
		});
		const id = await shared(friend, teamKit, {});
		expect(await shared(maker, teamKit, {})).toBe(id);
		expect(await open(friend, { shareId: id })).toMatchObject({
			kind: "shelf",
			kit: { name: "Team kit" },
		});
		expect(care.asked).toEqual([]);

		const { kitId } = await made(maker);
		const linkOnly = await shared(maker, kitId);
		await added(friend, linkOnly);
		expect(await share(friend, kitId)).toEqual({ code: "closed", ok: false });
		// Whoever holds the link can pass on that link, and no other.
		expect(
			await friend.t.action(api.kits.share.link, { shareId: linkOnly })
		).toMatchObject({ ok: true, url: expect.stringContaining(linkOnly) });
	});

	it("reads as closed when unknown, delisted, taken down or switched off", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		const id = await shared(maker, kitId);
		expect(await open(friend, { shareId: "nosuchlink" })).toEqual(CLOSED);
		for (const shelf of ["delisted", "taken_down", "withdrawn"] as const) {
			await maker.root.run((ctx) => ctx.db.patch("kits", kitId, { shelf }));
			expect(await open(friend, { shareId: id })).toEqual(CLOSED);
			expect(await add(friend, id)).toEqual({ code: "closed", ok: false });
		}
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "none" })
		);
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await open(friend, { shareId: id })).toEqual(CLOSED);
		expect(await share(maker, kitId)).toEqual({ code: "closed", ok: false });
	});
});

describe("the check before a link goes out", () => {
	it("says how many items still mention things only they know, note and slot included, and lets the link go", async () => {
		const { maker } = await setUp();
		// Its name is 1 and its "for when" line 2, so its items are 3, 4 and 5.
		model.flagged = [3, 5];
		const { kitId } = await made(maker, [
			plain("Walk", { note: "Kofi walked me home" }),
			plain("Ring someone", {
				action: { kind: "reach_out", slot: "my sister Ama" },
				// The app's own mark counts even where the check misses it.
				keptFlags: ["names_person"],
			} as Partial<MadeItem>),
			plain("Say it", { kind: "vent" }),
		]);

		expect(await share(maker, kitId)).toEqual({
			ask: { firstName: false, flagged: 3, piece: false },
			code: "ask",
			ok: false,
		});
		expect(model.calls).toHaveLength(1);
		expect(model.calls[0]).toContain("Kofi walked me home");
		expect(model.calls[0]).toContain("my sister Ama");
		expect(model.calls[0]).toContain("Say it");

		// The same words aren't read twice, and every later share says it again.
		await shared(maker, kitId, { acknowledged: true, firstName: "Efua" });
		expect(await share(maker, kitId, {})).toMatchObject({ code: "ask" });
		expect(model.calls).toHaveLength(1);

		// New words are read before a yes to the old ones counts.
		model.flagged = [3];
		await revise(maker, kitId, { name: "Walk with Kofi" });
		expect(await share(maker, kitId, { acknowledged: true })).toMatchObject({
			ask: { flagged: 2 },
		});
	});

	it('counts the kit\'s own name and "for when" line too', async () => {
		const { maker } = await setUp();
		const { kitId } = await made(maker);
		model.flagged = [1, 2];
		expect(await share(maker, kitId)).toMatchObject({
			ask: { flagged: 2 },
			code: "ask",
		});
		expect(model.calls[0]).toContain("Exam night");
		expect(model.calls[0]).toContain("The night before an exam");
	});

	it("says so when the wording couldn't be read, and still lets the link go", async () => {
		const { maker } = await setUp();
		model.flagged = "down";
		const { kitId } = await made(maker);
		expect(await share(maker, kitId)).toEqual({
			ask: { firstName: false, flagged: null, piece: false },
			code: "ask",
			ok: false,
		});
		await shared(maker, kitId, { acknowledged: true, firstName: "Efua" });
	});

	it.each([
		["the for-when line", "The night before", "crisis"],
		["an item's words", "Call Kofi", "crisis"],
		["banned content", "Call Kofi", "content"],
		["a check that's down", "The night before", "unavailable"],
	] as const)("never lets a link out over %s", async (_, about, kind) => {
		const { maker } = await setUp();
		const { kitId } = await made(maker);
		care.about = about;
		care.says = { kind };

		expect(
			await share(maker, kitId, { acknowledged: true, firstName: "Efua" })
		).toEqual({ code: kind, ok: false });
		const kept = await maker.root.run(async (ctx) => ({
			links: await ctx.db.query("kit_links").collect(),
			raised: await ctx.db.query("escalation_events").collect(),
		}));
		expect(kept.links).toEqual([]);
		expect(kept.raised).toHaveLength(kind === "crisis" ? 1 : 0);
	});

	it("catches a crisis phrase with the check down", async () => {
		const { maker } = await setUp();
		const { kitId } = await made(maker, [
			plain("Walk"),
			plain("Tea", { note: "for when I want to kill myself" }),
			plain("Sleep"),
		]);
		care.says = { kind: "unavailable" };
		expect(await share(maker, kitId)).toEqual({ code: "crisis", ok: false });
	});

	it("past the day's checks, catches crisis phrases and refuses the rest unread", async () => {
		const { maker } = await setUp();
		const fine = await made(maker);
		const heavy = await made(maker, [
			plain("Walk"),
			plain("Tea", { note: "for when I want to kill myself" }),
			plain("Sleep"),
		]);
		while (await maker.t.mutation(internal.kits.wordsCheck.beginCheck, {})) {
			// Uses up the day's checks.
		}

		expect(await share(maker, fine.kitId)).toEqual({
			code: "unavailable",
			ok: false,
		});
		expect(await share(maker, heavy.kitId)).toEqual({
			code: "crisis",
			ok: false,
		});
		expect(care.asked).toEqual([]);
		expect(model.calls).toEqual([]);
		const kept = await maker.root.run(async (ctx) => ({
			links: await ctx.db.query("kit_links").collect(),
			raised: await ctx.db.query("escalation_events").collect(),
		}));
		expect(kept.links).toEqual([]);
		expect(kept.raised).toHaveLength(1);
	});

	it("asks before their piece goes with the kit, once until they stop sharing", async () => {
		const { friend, maker } = await setUp();
		const piece = (requestId: string) =>
			maker.root.run((ctx) =>
				ctx.db.insert("pieces", {
					audioKey: `pieces/${requestId}.mp3`,
					description: "for the night my sister left",
					emotionalProfileId: maker.profileId,
					instrumental: true,
					lengthS: 60,
					modelId: "music_v1",
					origin: "kit",
					price: 100,
					requestedAt: NOW,
					requestId,
					state: "ready",
				})
			);
		const pieceId = await piece("one");
		const { kitId } = await made(maker, [
			plain("Walk"),
			plain("Tea"),
			plain("My calm one", { contentKey: pieceId, kind: "piece" }),
		]);
		expect(await share(maker, kitId)).toMatchObject({
			ask: { piece: true },
			code: "ask",
		});
		const id = await shared(maker, kitId, {
			agreedPiece: true,
			firstName: "Efua",
		});
		expect(await shared(maker, kitId, {})).toBe(id);

		// Another piece in a new version is its own yes, and stays home until then.
		await revise(maker, kitId, {
			contentKey: await piece("two"),
			kind: "piece",
			name: "My second one",
		});
		expect(await share(maker, kitId, {})).toMatchObject({
			ask: { piece: true },
		});
		const sent = names(await open(friend, { shareId: id }));
		expect(sent[0]).toBe("Walk");
		expect(sent).not.toContain("My second one");
		expect(await shared(maker, kitId, { agreedPiece: true })).toBe(id);

		await maker.t.mutation(api.kits.share.stop, { kitId });
		expect(await share(maker, kitId)).toMatchObject({
			ask: { piece: true },
			code: "ask",
		});
		await shared(maker, kitId, { agreedPiece: true, firstName: "Efua" });
	});
});

describe("a link-only kit", () => {
	it("is added only once they've said yes to an unchecked kit, and an item comes back the same way", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		const id = await shared(maker, kitId);

		const refused = { code: "needs_acknowledgement", ok: false };
		expect(await add(friend, id, false)).toEqual(refused);
		// Its kit id is no way round the link.
		expect(
			await friend.t.mutation(api.kits.install.add, {
				acknowledgedUnreviewed: true,
				kitId,
				source: "shelf",
			})
		).toEqual({ code: "closed", ok: false });
		const installId = await added(friend, id);

		const page = await open(friend, { kitId });
		expect(page).toMatchObject({ kind: "link_only" });
		expect((await friend.t.query(api.kits.mine.list, {}))?.installed).toEqual([
			expect.objectContaining({
				kit: expect.objectContaining({ linkOnly: true }),
			}),
		]);

		const itemKey = page.kind === "closed" ? "" : page.kit.items[0]?.itemKey;
		const item = { installId, itemKey: itemKey ?? "" };
		await friend.t.mutation(api.kits.install.removeItem, item);
		expect(await friend.t.mutation(api.kits.install.restoreItem, item)).toEqual(
			refused
		);
		expect(
			await friend.t.mutation(api.kits.install.restoreItem, {
				...item,
				acknowledgedUnreviewed: true,
			})
		).toEqual({ ok: true });
	});

	it("shows no campus or Xolacer, which are for a kit Xolace checked", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		const id = await shared(maker, kitId);
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, {
				credit: { campus: "KNUST", firstName: "Efua", kind: "person" },
				makerType: "xolacer",
			})
		);
		const page = await open(friend, { shareId: id });
		expect(JSON.stringify(page)).not.toContain("KNUST");
		expect(JSON.stringify(page)).not.toContain("xolacer");
		expect(JSON.stringify(page)).not.toContain(maker.profileId);
	});

	it("asks nothing of its own maker, who can add it back after removing it", async () => {
		const { maker } = await setUp();
		const { installId, kitId } = await made(maker);
		await shared(maker, kitId);
		await maker.t.mutation(api.kits.install.uninstall, { installId });
		await settle(maker);

		expect(await open(maker, { kitId })).toMatchObject({
			isMaker: true,
			sharing: true,
		});
		expect(
			await maker.t.mutation(api.kits.install.add, { kitId, source: "shelf" })
		).toMatchObject({ existing: false, ok: true });
	});
});

describe("an item added back to a link-only kit", () => {
	it("comes in the version their link opens now", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		const id = await shared(maker, kitId);
		const installId = await added(friend, id);
		const comesBackAs = () => firstItemAgain(friend, kitId, installId);

		await revise(maker, kitId, { name: "Walk further" });
		expect(await comesBackAs()).toBe("Walk");
		await shared(maker, kitId, {});
		expect(await comesBackAs()).toBe("Walk further");
	});
});

describe("a copy whose person adds the kit again by a new link", () => {
	it("stays as it is, and takes what it adds back from the new link", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		const installId = await added(friend, await shared(maker, kitId));
		await maker.t.mutation(api.kits.share.stop, { kitId });
		await revise(maker, kitId, { name: "Walk further" });
		const next = await shared(maker, kitId);

		expect(await add(friend, next)).toEqual({
			existing: true,
			installId,
			ok: true,
		});
		expect(names(await open(friend, { kitId }))[0]).toBe("Walk");
		expect(await firstItemAgain(friend, kitId, installId)).toBe("Walk further");
	});
});

describe("stopping", () => {
	it("closes the link for good, leaves copies as they were, and sharing again makes a new link", async () => {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		const id = await shared(maker, kitId);
		const installId = await added(friend, id);
		expect(await friend.t.mutation(api.kits.share.stop, { kitId })).toEqual({
			code: "closed",
			ok: false,
		});
		// A clean way out works with kits switched off.
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await maker.t.mutation(api.kits.share.stop, { kitId })).toEqual({
			ok: true,
		});
		vi.unstubAllEnvs();

		expect(await open(friend, { shareId: id })).toEqual(CLOSED);
		expect(await maker.t.query(api.kits.mine.made, {})).toMatchObject([
			{ state: "withdrawn" },
		]);
		const copy = await open(friend, { kitId });
		expect(copy).toMatchObject({
			kind: "link_only",
			kit: { maker: { credit: { kind: "former" } } },
		});

		const comesBackAs = () => firstItemAgain(friend, kitId, installId);
		// What the maker writes after stopping stays theirs…
		await revise(maker, kitId, { name: "Something private" });
		expect(await comesBackAs()).toBe("Walk");

		expect(await share(maker, kitId, {})).toMatchObject({
			ask: { firstName: true },
		});
		const next = await shared(maker, kitId);
		expect(next).not.toBe(id);
		// …from whoever had the old link, even once a new one is out.
		expect(await comesBackAs()).toBe("Walk");
		expect(await open(friend, { shareId: id })).toEqual(CLOSED);
		expect(await maker.t.query(api.kits.mine.made, {})).toMatchObject([
			{ state: "link_only" },
		]);
	});

	it("happens with a data wipe or account deletion, and the kit stays with who has it", async () => {
		for (const erase of ["wipe", "delete"] as const) {
			const { friend, maker } = await setUp();
			const { installId, kitId } = await made(maker);
			const id = await shared(maker, kitId);
			await added(friend, id);
			// Once shared, their own copy going doesn't take the kit.
			await maker.t.mutation(api.kits.install.uninstall, { installId });
			expect(await open(friend, { shareId: id })).toMatchObject({
				kind: "link_only",
			});

			if (erase === "wipe") {
				await maker.root.mutation(internal.jobs.dataWipe.wipe, {
					emotionalProfileId: maker.profileId,
				});
			} else {
				await maker.root.run((ctx) =>
					ctx.db.patch("users", maker.userId, { accountStatus: "deleted" })
				);
				await maker.root.mutation(internal.jobs.accountDeletion.purgeUser, {
					userId: maker.userId,
				});
			}
			await settle(maker);

			expect(await open(friend, { shareId: id })).toEqual(CLOSED);
			expect(await open(friend, { kitId })).toMatchObject({
				kind: "link_only",
				kit: { maker: { credit: { kind: "former" } } },
			});
		}
	});
});

describe("a kit link that comes in", () => {
	it("waits while the safeguard is on, for three days at most", async () => {
		const { friend } = await setUp();
		const opens = (now = NOW) =>
			friend.t.query(api.kits.share.linksOpen, { now });
		expect(await opens()).toBe(true);
		await seedSession(friend.root, friend.profileId, {
			createdAt: NOW - HOUR,
			safeguardLevel: "elevated",
		});
		expect(await opens()).toBe(false);
		// A phone whose clock runs ahead waits as long as anyone's.
		expect(await opens(NOW + 72 * HOUR)).toBe(false);
		// Nor does one that sends no real time.
		expect(await opens(Number.NaN)).toBe(false);
		vi.setSystemTime(NOW + 72 * HOUR);
		expect(await opens(NOW + 72 * HOUR)).toBe(true);
	});

	it("is asked for after onboarding only with kits on and no safeguard", async () => {
		const { friend } = await setUp();
		const asks = (now = NOW) =>
			friend.t.query(api.kits.share.asksForLink, { now });
		expect(await asks()).toBe(true);
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await asks()).toBe(false);
		vi.unstubAllEnvs();
		await seedSession(friend.root, friend.profileId, {
			createdAt: NOW - HOUR,
			safeguardLevel: "elevated",
		});
		expect(await asks()).toBe(false);
		expect(await asks(Number.NaN)).toBe(false);
	});

	/** An add of a kit someone else made, now on the shelf: what the copy keeps and what's sent. */
	async function addedAs(by: "kitId" | "shareId", source?: InstallSource) {
		const { friend, maker } = await setUp();
		const { kitId } = await made(maker);
		const shareId = await shared(maker, kitId);
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "listed" })
		);
		captured.length = 0;
		const result = await friend.t.mutation(api.kits.install.add, {
			...(by === "kitId" ? { kitId } : { shareId }),
			...(source ? { source } : {}),
		});
		expect(result).toMatchObject({ existing: false, ok: true });
		const install = await friend.root.run((ctx) =>
			ctx.db
				.query("kit_installs")
				.withIndex("by_emotionalProfileId_and_kitId", (q) =>
					q.eq("emotionalProfileId", friend.profileId)
				)
				.unique()
		);
		const [sent] = captured.filter((e) => e.event === "kit_installed");
		expect(JSON.stringify(captured)).not.toContain(shareId);
		return { install, sent: sent?.properties };
	}

	it("keeps on the copy how it came in after an install, and sends that without the link", async () => {
		const source = "link_after_install_paste";
		const { install, sent } = await addedAs("shareId", source);
		expect(install?.source).toBe(source);
		expect(install?.linkId).toBeDefined();
		expect(sent).toEqual({
			install_source: source,
			item_count: 3,
			kit_source: "shelf",
			maker_type: "user",
		});
	});

	it.each([
		["leaves it out", "shareId", undefined],
		["calls a link's add the shelf's", "shareId", "shelf"],
		["calls a shelf add a link's", "kitId", "link_after_install_paste"],
	] as const)(
		"adds the kit but keeps and sends no source when the app %s",
		async (_, by, source) => {
			const { install, sent } = await addedAs(by, source);
			expect(install).not.toBeNull();
			expect(install).not.toHaveProperty("source");
			expect(sent).toEqual({
				item_count: 3,
				kit_source: "shelf",
				maker_type: "user",
			});
		}
	);
});
