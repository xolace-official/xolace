// @vitest-environment edge-runtime
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import {
	add,
	addByLink,
	admin,
	decide,
	declareAge,
	edit,
	KIT,
	listed,
	made,
	NOW,
	pageOf,
	plain,
	remixed,
	removeCopy,
	setUp,
	starting,
	submit,
} from "./review.helpers";
import type { MadeItem } from "./validators";

/**
 * Taking a kit, or one item of it, down (#1248): what its holders, its maker and
 * the team are left with.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: {
		capture: () => Promise.resolve(),
	},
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
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const SHARE_ID = "a".repeat(24);
const WHY = { note: "It explains a method", reason: "self_harm" } as const;

/** Enough items that the kit is still one without the first. */
const FOUR = { items: [...KIT.items, plain("Stretch")] };

type TakeDownArgs = FunctionArgs<typeof api.admin.kitTakedowns.takeDown>;

const takeDown = (
	u: SeededUser,
	kitId: Id<"kits">,
	more: Partial<TakeDownArgs> = {}
) =>
	admin(u).mutation(api.admin.kitTakedowns.takeDown, {
		...WHY,
		kitId,
		...more,
	});

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);
/** Every batch of this job still to run fails to. */
const stopJobs = (u: SeededUser, job: string) =>
	u.root.run(async (ctx) => {
		const jobs = await ctx.db.system.query("_scheduled_functions").collect();
		for (const { _id, name, state } of jobs) {
			if (state.kind === "pending" && name.includes(job)) {
				await ctx.scheduler.cancel(_id);
			}
		}
	});
const notices = (u: SeededUser) => u.t.query(api.kits.notices.list, {});
const mine = async (u: SeededUser) =>
	(await u.t.query(api.kits.mine.list, {}))?.installed.length;

/** What's left of anyone's copies: the records, their tools and purges still to run. */
const copiesLeft = (u: SeededUser) =>
	u.root.run(async (ctx) => ({
		installs: (await ctx.db.query("kit_installs").collect()).length,
		purges: (await ctx.db.query("kit_purges").collect()).length,
		tools: (await ctx.db.query("memory_items").collect()).filter(
			({ source }) => source.kind === "kit"
		).length,
	}));

/** Whose notices a push was scheduled for, sent or not. */
const pushedTo = (u: SeededUser) =>
	u.root.run(async (ctx) => {
		const jobs = await ctx.db.system.query("_scheduled_functions").collect();
		const sent: (Id<"emotional_profiles"> | undefined)[] = [];
		for (const { args, name } of jobs) {
			if (name.includes("kits/push")) {
				const [{ noticeId }] = args as [{ noticeId: Id<"kit_notices"> }];
				const notice = await ctx.db.get("kit_notices", noticeId);
				sent.push(notice?.emotionalProfileId);
			}
		}
		return sent;
	});

const audited = (u: SeededUser) =>
	u.root.run(async (ctx) =>
		(await ctx.db.query("admin_audit_log").collect()).map(
			({ action }) => action
		)
	);
const kitRow = (u: SeededUser, kitId: Id<"kits">) =>
	u.root.run((ctx) => ctx.db.get("kits", kitId));
const onShelf = async (u: SeededUser) =>
	(await u.t.query(api.kits.shelf.forNeed, { need: "exams" }))?.map(
		({ id }) => id
	) ?? [];
const pause = (u: SeededUser, kitId: Id<"kits">) =>
	admin(u).mutation(api.admin.kitTakedowns.pause, { kitId });
const lift = (u: SeededUser, kitId: Id<"kits">) =>
	admin(u).mutation(api.admin.kitTakedowns.lift, { kitId });
const relist = (u: SeededUser, kitId: Id<"kits">) =>
	admin(u).mutation(api.admin.kitReports.relist, { kitId });
const delist = (u: SeededUser, kitId: Id<"kits">) =>
	admin(u).mutation(api.admin.kitReports.delist, {
		kitId,
		reason: "health_claim",
	});

/** Reports the kit for something serious, which delists it; the case that opens. */
async function report(u: SeededUser, kitId: Id<"kits">) {
	await u.t.mutation(api.kits.report.send, {
		kitId,
		reason: "self_harm",
		surface: "page",
	});
	const cases = await admin(u).query(api.admin.kitReports.listCases, {});
	const found = cases.find((open) => open.kitId === kitId);
	if (!found) {
		throw new Error("no report");
	}
	return found.id;
}

/** The key of an item of the version others get. */
async function keyOf(u: SeededUser, kitId: Id<"kits">, name: string) {
	const { liveVersionId } = (await kitRow(u, kitId)) ?? {};
	const version = await u.root.run(async (ctx) =>
		liveVersionId ? await ctx.db.get("kit_versions", liveVersionId) : null
	);
	const item = version?.items.find((i) => i.name === name);
	if (!item) {
		throw new Error(`no ${name}`);
	}
	return item.itemKey;
}

/** The tool their copy keeps for an item. */
async function toolOf(
	u: SeededUser,
	installId: Id<"kit_installs">,
	itemKey: string
) {
	const install = await u.root.run((ctx) =>
		ctx.db.get("kit_installs", installId)
	);
	const entry = install?.items.find((i) => i.itemKey === itemKey);
	if (!entry) {
		throw new Error("no tool");
	}
	return entry.toolId;
}

const itemNames = async (u: SeededUser, kitId: Id<"kits">) => {
	const page = await pageOf(u, { kitId });
	return page.kind === "closed" ? [] : page.kit.items.map(({ name }) => name);
};

/** Saves the kit without an item, sends that for review and has it approved. */
async function dropAndSend(u: SeededUser, kitId: Id<"kits">, dropped?: string) {
	const kit = await u.t.query(api.kits.make.editing, { kitId, now: NOW });
	if (!kit) {
		throw new Error("not editable");
	}
	const { delisted: _delisted, onShelf: _onShelf, ...words } = kit;
	const items = kit.items
		.filter(({ itemKey, name }) => itemKey && name !== dropped)
		.map(({ key: _, picked: __, ...item }) => item) as MadeItem[];
	await u.t.mutation(api.kits.make.saveVersion, { ...words, items, kitId });
	await submit(u, kitId);
	const reviewId = (await kitRow(u, kitId))?.pendingReviewId;
	if (!reviewId) {
		throw new Error("not sent");
	}
	return reviewId;
}

const dropAndApprove = async (...args: Parameters<typeof dropAndSend>) =>
	await decide(args[0], await dropAndSend(...args));

describe("taking a kit down", () => {
	it("purges every copy, closes its link for good and tells whoever had it, without a push", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const holders: SeededUser[] = [];
		// More than one batch takes.
		for (let n = 3; n <= 30; n += 1) {
			const holder = await asNewUser(n, maker.root);
			await add(holder, kitId);
			holders.push(holder);
		}

		await takeDown(maker, kitId);

		// At once, before any batch has run.
		expect(await mine(other)).toBe(0);
		expect(await pageOf(other, { kitId })).toEqual({ kind: "closed" });

		await settle(maker);
		expect(await copiesLeft(maker)).toEqual({
			installs: 0,
			purges: 0,
			tools: 0,
		});
		for (const holder of [other, ...holders]) {
			expect(await notices(holder)).toMatchObject([
				{ kind: "copy_taken_down", kitName: "Exam night" },
			]);
		}
		// Its maker's phone alone, for the approval and for this.
		expect(await pushedTo(maker)).toEqual([maker.profileId, maker.profileId]);
	});

	it.each([
		["the kit", undefined],
		["an item of it", "Walk"],
	])(
		"finishes taking %s from every copy after it stopped halfway, telling each holder once",
		async (_, item) => {
			const { maker, other } = await setUp();
			const kitId = await listed(maker, FOUR);
			await add(other, kitId);
			const holders = [other];
			for (let n = 3; n <= 30; n += 1) {
				const holder = await asNewUser(n, maker.root);
				await add(holder, kitId);
				holders.push(holder);
			}
			const itemKey = item && (await keyOf(maker, kitId, item));
			await takeDown(maker, kitId, { itemKey });
			const takedowns = async () =>
				(await admin(maker).query(api.admin.kits.get, { kitId }))?.takedowns;
			const told = async () =>
				(await Promise.all(holders.map(notices))).map((all) => all.length);
			const stop = () => stopJobs(maker, "kits/takedown");
			await stop();
			const [takedown] = await maker.root.run((ctx) =>
				ctx.db.query("kit_takedowns").collect()
			);
			if (!takedown) {
				throw new Error("no takedown");
			}
			await maker.root.mutation(internal.kits.takedown.purge, {
				takedownId: takedown._id,
			});
			await stop();
			expect((await told()).filter((count) => count === 0)).not.toEqual([]);
			expect(await takedowns()).toMatchObject([{ unfinished: true }]);

			vi.setSystemTime(NOW + 60 * 60 * 1000);
			await maker.root.mutation(internal.kits.takedown.resume, {});
			await settle(maker);
			expect(await told()).toEqual(holders.map(() => 1));
			expect((await takedowns())?.[0]).not.toHaveProperty("unfinished");

			// Done, so running it again does nothing.
			await maker.root.mutation(internal.kits.takedown.purge, {
				takedownId: takedown._id,
			});
			await settle(maker);
			expect(await told()).toEqual(holders.map(() => 1));
		}
	);

	it.each([
		["the kit", undefined, 0],
		["an item of it", "Walk", 3],
	])(
		"isn't finished with %s while a copy's tools are left, and goes on with those that stopped",
		async (_, item, kept) => {
			const { maker, other } = await setUp();
			const kitId = await listed(maker, FOUR);
			await add(other, kitId);
			const itemKey = item && (await keyOf(maker, kitId, item));
			await takeDown(maker, kitId, { itemKey });
			await stopJobs(maker, "kits/takedown");
			const takedown = await maker.root.run((ctx) =>
				ctx.db.query("kit_takedowns").unique()
			);
			if (!takedown) {
				throw new Error("no takedown");
			}
			const toolsOfOther = () =>
				maker.root.run(
					async (ctx) =>
						(await ctx.db.query("memory_items").collect()).filter(
							({ emotionalProfileId, source }) =>
								emotionalProfileId === other.profileId && source.kind === "kit"
						).length
				);
			const takedowns = async () =>
				(await admin(maker).query(api.admin.kits.get, { kitId }))?.takedowns;

			// The kits made from it come first; then every copy lost it, but what
			// was to clear its tools stopped.
			await maker.root.mutation(internal.kits.takedown.reach, {
				takedownId: takedown._id,
			});
			await stopJobs(maker, "kits/takedown");
			await maker.root.mutation(internal.kits.takedown.purge, {
				takedownId: takedown._id,
			});
			await stopJobs(maker, "kits/purge");
			await settle(maker);
			expect(await toolsOfOther()).toBe(FOUR.items.length);
			expect(await takedowns()).toMatchObject([{ unfinished: true }]);

			vi.setSystemTime(Date.now() + 60 * 60 * 1000);
			await maker.root.mutation(internal.kits.takedown.resume, {});
			await settle(maker);
			expect(await toolsOfOther()).toBe(kept);
			expect((await takedowns())?.[0]).not.toHaveProperty("unfinished");
		}
	);

	it("closes its link for good, and its maker reads why and nothing more of it", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		await addByLink(maker, other, kitId);
		await takeDown(maker, kitId);

		expect(await pageOf(other, { shareId: SHARE_ID })).toEqual({
			kind: "closed",
		});
		expect(await maker.t.action(api.kits.share.link, { kitId })).toMatchObject({
			code: "closed",
		});
		expect(await pageOf(maker, { kitId })).toMatchObject({
			canShare: false,
			kit: { items: [], name: "Exam night" },
			takenDown: WHY,
		});
		expect(
			await maker.t.query(api.kits.make.editing, { kitId, now: NOW })
		).toBeNull();
		expect(await maker.t.query(api.kits.mine.made, {})).toMatchObject([
			{ state: "taken_down" },
		]);
		expect(await notices(maker)).toMatchObject([
			{ kind: "submissions_paused" },
			{ kind: "taken_down", kitName: "Exam night", ...WHY },
		]);
		await expectCode(() => relist(maker, kitId), "not_delisted");
		await expectCode(() => takeDown(maker, kitId), "taken_down");
	});

	it("pauses its maker, whose other kits stay, until an admin lifts that", async () => {
		const { maker, other } = await setUp();
		const kept = await listed(maker);
		const kitId = await listed(maker, { name: "Worse" });
		await takeDown(maker, kitId);

		expect(await onShelf(other)).toEqual([kept]);
		const next = await made(maker, { name: "Another" });
		expect((await starting(maker, next))?.blocked).toBe("maker_paused");
		await lift(maker, kitId);
		const start = await starting(maker, next);
		expect(start).not.toBeNull();
		expect(start?.blocked).toBeUndefined();
		expect(await audited(maker)).toEqual(["kit_takedown", "kit_maker_lift"]);
	});

	it("upholds the report that led to it", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const caseId = await report(other, kitId);
		expect(await takeDown(maker, kitId, { caseId })).toEqual({
			reportOpen: false,
		});

		expect(
			await admin(maker).query(api.admin.kitReports.listCases, {})
		).toEqual([]);
		expect(
			await admin(maker).query(api.admin.kits.get, { kitId })
		).toMatchObject({
			reports: [{ state: "upheld" }],
			shelf: "taken_down",
			takedowns: [WHY],
		});
	});

	it("answers only the report the admin was looking at, never one decided or sent since", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker, FOUR);
		const itemKey = await keyOf(maker, kitId, "Walk");
		const seen = await report(other, kitId);
		// From the kit's page, a report nobody opened yet is decided first.
		await expectCode(() => takeDown(maker, kitId), "report_open");
		await expectCode(() => takeDown(maker, kitId, { itemKey }), "report_open");
		await admin(maker, 8).mutation(api.admin.kitReports.dismiss, {
			caseId: seen,
		});
		const next = await report(other, kitId);
		await expectCode(
			() => takeDown(maker, kitId, { caseId: seen }),
			"case_decided"
		);
		const elsewhere = await listed(maker, { name: "Another" });
		await expectCode(
			() => takeDown(maker, elsewhere, { caseId: next }),
			"case_not_found"
		);

		const page = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(page).toMatchObject({
			reports: [
				{ id: next, state: "open" },
				{ id: seen, state: "dismissed" },
			],
			takedowns: [],
		});
	});

	it("is another admin's when they entered the kit", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await admin(maker, 8).mutation(
			api.admin.kitEntry.enter,
			{ ...KIT, needs: ["exams"] }
		);
		await decide(maker, reviewId);
		await expectCode(
			() =>
				admin(maker, 8).mutation(api.admin.kitTakedowns.takeDown, {
					...WHY,
					kitId,
				}),
			"own_kit"
		);
		await takeDown(maker, kitId);
		await expectCode(() => pause(maker, kitId), "no_maker");
	});

	it("leaves none of the team's words once its maker erases their data", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await takeDown(maker, kitId);
		await maker.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: maker.profileId,
		});
		await settle(maker);

		const page = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(page?.takedowns).toMatchObject([{ reason: WHY.reason }]);
		expect(JSON.stringify(page)).not.toContain(WHY.note);
	});
});

describe("taking one item down", () => {
	it("takes it from every copy, one whose kit had dropped it too, and tells its holder", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker, FOUR);
		const installId = await add(other, kitId);
		const itemKey = await keyOf(maker, kitId, "Walk");
		const walkId = await toolOf(other, installId, itemKey);
		await dropAndApprove(maker, kitId, "Walk");
		expect(await itemNames(other, kitId)).toContain("Walk");
		await takeDown(maker, kitId, { itemKey });

		// At once, before any batch has run.
		expect(await itemNames(other, kitId)).not.toContain("Walk");
		await expect(
			other.t.mutation(api.memory.remember.correct, {
				itemId: walkId,
				text: "Walk my way",
			})
		).rejects.toMatchObject({ data: { code: "memory_item_gone" } });
		await settle(maker);
		expect(await copiesLeft(maker)).toMatchObject({ installs: 2, purges: 0 });
		expect(await notices(other)).toMatchObject([
			{ kind: "copy_item_taken_down", kitName: "Exam night" },
		]);
		expect(
			await other.t.mutation(api.kits.install.restoreItem, {
				installId,
				itemKey,
			})
		).toMatchObject({ ok: false });
		// What anyone new gets never had it: the kit stays where it is.
		expect(await onShelf(other)).toEqual([kitId]);
	});

	it("names it to staff as they could read it, never as its maker renamed it since", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker, FOUR);
		const [first] = FOUR.items;
		const name = first?.name ?? "";
		const itemKey = await keyOf(maker, kitId, name);
		await edit(maker, kitId, "Text Kofi");
		await takeDown(maker, kitId, { itemKey });

		const page = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(page?.takedowns).toMatchObject([{ item: name }]);
		expect(JSON.stringify(page)).not.toContain("Text Kofi");
	});

	it("keeps the kit off the shelf until a version without it is approved", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker, FOUR);
		await add(other, kitId);
		const itemKey = await keyOf(maker, kitId, "Walk");
		await takeDown(maker, kitId, { itemKey });
		await settle(maker);

		expect(await onShelf(other)).toEqual([]);
		await expectCode(() => relist(maker, kitId), "item_taken_down");
		expect(await pageOf(maker, { kitId })).toMatchObject({
			delisted: { by: "team", item: "Walk", ...WHY },
		});
		expect((await notices(maker)).slice(0, 2)).toMatchObject([
			{ kind: "submissions_paused" },
			{ item: "Walk", kind: "item_taken_down", ...WHY },
		]);
		await lift(maker, kitId);
		expect((await starting(maker, kitId))?.blocked).toBe("item_taken_down");
		await dropAndApprove(maker, kitId);
		expect(await onShelf(other)).toEqual([kitId]);
		expect(await itemNames(other, kitId)).toEqual([
			"Call a friend",
			"Make tea",
			"Stretch",
		]);
		expect(await audited(maker)).toEqual([
			"kit_item_takedown",
			"kit_maker_lift",
		]);
	});

	it("calls off a version in review that still has it", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker, FOUR);
		const itemKey = await keyOf(maker, kitId, "Walk");
		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		const reviewId = (await kitRow(maker, kitId))?.pendingReviewId;
		await takeDown(maker, kitId, { itemKey });

		expect(await admin(maker).query(api.admin.kits.listQueue, {})).toEqual([]);
		if (!reviewId) {
			throw new Error("never sent");
		}
		await expectCode(() => decide(maker, reviewId), "review_not_found");
	});

	it.each([
		["the kit was up", false],
		["a report had taken the kit off first", true],
	])(
		"keeps a version in review that has none of it, when %s, and puts the kit back with that",
		async (_, reported) => {
			const { maker, other } = await setUp();
			const kitId = await listed(maker, FOUR);
			const itemKey = await keyOf(maker, kitId, "Walk");
			const reviewId = await dropAndSend(maker, kitId, "Walk");
			const caseId = reported ? await report(other, kitId) : undefined;
			await takeDown(maker, kitId, { caseId, itemKey });

			expect(await onShelf(other)).toEqual([]);
			expect(
				await admin(maker).query(api.admin.kits.listQueue, {})
			).toMatchObject([{ id: reviewId, kind: "fix" }]);
			expect(await pageOf(maker, { kitId })).toMatchObject({
				review: { state: "waiting" },
			});
			await decide(maker, reviewId);
			expect(await onShelf(other)).toEqual([kitId]);
			expect(await itemNames(other, kitId)).not.toContain("Walk");
		}
	);

	it("decides nothing about a report of a version without it", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker, FOUR);
		const itemKey = await keyOf(maker, kitId, "Walk");
		await dropAndApprove(maker, kitId, "Walk");
		const caseId = await report(other, kitId);
		// The admin is told, since they answered it with this.
		expect(await takeDown(maker, kitId, { caseId, itemKey })).toEqual({
			reportOpen: true,
		});

		expect(await onShelf(other)).toEqual([]);
		expect(
			await admin(maker).query(api.admin.kits.get, { kitId })
		).toMatchObject({ reports: [{ state: "open" }], shelf: "delisted" });
	});

	it("tells a paused maker the fix has to wait, and lets them send it once that's lifted", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker, FOUR);
		await takeDown(maker, kitId, {
			itemKey: await keyOf(maker, kitId, "Walk"),
		});
		await edit(maker, kitId, "Slow walk");

		const held = await pageOf(maker, { kitId });
		expect(held).toMatchObject({ canEdit: true, delisted: { paused: true } });
		expect(held).not.toHaveProperty("canSubmit");
		await lift(maker, kitId);
		const open = await pageOf(maker, { kitId });
		expect(open).toMatchObject({ canSubmit: true });
		expect(open).not.toMatchObject({ delisted: { paused: true } });
	});

	it("keeps the fix of a kit only shared by link from going for review with it", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker, FOUR);
		await addByLink(maker, other, kitId);
		const itemKey = await keyOf(maker, kitId, "Walk");
		// Changed, and not sent yet: it still has the item.
		await edit(maker, kitId, "Walk far");
		await takeDown(maker, kitId, { itemKey });
		const send = () =>
			maker.t.action(api.kits.linkFix.send, { firstName: "Efua", kitId });

		expect(await pageOf(other, { shareId: SHARE_ID })).toEqual({
			kind: "closed",
		});
		expect(await send()).toMatchObject({ code: "closed" });
		await cutTo(maker, kitId, (name) => name !== "Walk far");
		expect(await send()).toMatchObject({ ok: true });
	});

	it("keeps a version its maker never sent from going out by link with it", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		await addByLink(maker, other, kitId);
		const { liveVersionId: sent } = (await kitRow(maker, kitId)) ?? {};
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			items: [...KIT.items, plain("Fast all day")],
			kitId,
			versionId: sent ?? "",
		});
		const { liveVersionId: saved } = (await kitRow(maker, kitId)) ?? {};
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, {
				shareCheck: { flagged: 0, versionId: saved as Id<"kit_versions"> },
			})
		);
		await takeDown(maker, kitId, {
			itemKey: await keyOf(maker, kitId, "Fast all day"),
		});

		// What the link opens never had it, so it stays open on that.
		expect(await pageOf(other, { shareId: SHARE_ID })).toMatchObject({
			kind: "link_only",
		});
		expect(await share(maker, kitId)).toMatchObject({ code: "closed" });
		// One that was on its way out when the item was taken down.
		expect(
			await maker.t.mutation(internal.kits.share.mint, {
				firstName: "Efua",
				kitId,
				shareId: "b".repeat(24),
				versionId: saved,
			})
		).toMatchObject({ code: "unavailable" });
		await cutTo(maker, kitId, (name) => name !== "Fast all day");
		expect(await share(maker, kitId)).toMatchObject({ ok: true });
	});
});

/** What "Make your own" starts them with, as the app sends it on. */
async function draftOf(u: SeededUser, remixOfKitId: Id<"kits">) {
	const drafted = await u.t.action(api.ai.kits.draft, {
		from: "remix",
		now: NOW,
		remixOfKitId,
	});
	if (!drafted.ok) {
		throw new Error(drafted.code);
	}
	const { draft } = drafted;
	return {
		...draft,
		items: draft.items.map(
			({ key, picked: _, suggestion: __, ...item }) =>
				({ ...item, itemKey: key }) as MadeItem
		),
		remixOfKitId,
	};
}

const saveRemix = (u: SeededUser, draft: Awaited<ReturnType<typeof draftOf>>) =>
	u.t.mutation(api.kits.make.save, {
		...draft,
		from: "remix",
		needs: ["exams"],
		prompted: false,
		todayStartsAt: NOW,
	});

/** Their own kit from one they have, with items of theirs `added`, and one `reworded`. */
async function remixOfTheirs(
	u: SeededUser,
	remixOfKitId: Id<"kits">,
	{
		added = ["Hum", "Draw", "Sit outside"],
		reworded,
	}: { added?: string[]; reworded?: string } = {}
) {
	const draft = await draftOf(u, remixOfKitId);
	const result = await saveRemix(u, {
		...draft,
		items: [
			...draft.items.map((item) =>
				item.name === reworded ? { ...item, name: `My ${item.name}` } : item
			),
			...added.map((name) => plain(name)),
		],
	});
	if (!result.ok) {
		throw new Error(result.code);
	}
	return result.kitId;
}

/** Saves their kit with only the items `keep` picks, by the name `name`. */
async function cutTo(
	u: SeededUser,
	kitId: Id<"kits">,
	keep: (name: string) => boolean,
	more: { forWhen?: string; name?: string } = {}
) {
	const kit = await u.t.query(api.kits.make.editing, { kitId, now: NOW });
	if (!kit) {
		throw new Error("not editable");
	}
	const { delisted: _delisted, onShelf: _onShelf, ...words } = kit;
	const items = kit.items
		.filter(({ itemKey, name }) => itemKey && keep(name))
		.map(({ key: _, picked: __, ...item }) => item) as MadeItem[];
	return await u.t.mutation(api.kits.make.saveVersion, {
		...words,
		...more,
		items,
		kitId,
	});
}

const share = (u: SeededUser, kitId: Id<"kits">) =>
	u.t.action(api.kits.share.link, { firstName: "Ama", kitId });

describe("a kit someone made from one that was taken down", () => {
	it("goes to no one until everything that came with it is out, and stays theirs to use", async () => {
		const { maker, other } = await setUp();
		await declareAge(other);
		const kitId = await listed(maker);
		await add(other, kitId);
		const mineId = await remixOfTheirs(other, kitId, { reworded: "Walk" });
		expect((await starting(other, mineId))?.blocked).toBeUndefined();
		await takeDown(maker, kitId);
		await settle(maker);

		const page = await pageOf(other, { kitId: mineId });
		expect(page).toMatchObject({
			canShare: false,
			heldBack: {
				forWhen: true,
				items: ["My Walk", "Call a friend", "Make tea"],
				name: true,
			},
		});
		expect(page).not.toHaveProperty("canSubmit");
		expect(await itemNames(other, mineId)).toHaveLength(6);
		expect(await share(other, mineId)).toMatchObject({ code: "closed" });
		expect((await starting(other, mineId))?.blocked).toBe("item_taken_down");
		expect(await submit(other, mineId)).toMatchObject({
			code: "item_taken_down",
		});

		const theirs = (name: string) =>
			["Hum", "Draw", "Sit outside"].includes(name);
		await cutTo(other, mineId, theirs);
		expect(await pageOf(other, { kitId: mineId })).toMatchObject({
			heldBack: { forWhen: true, items: [], name: true },
		});
		await cutTo(other, mineId, theirs, { forWhen: "Any night", name: "Mine" });
		const clean = await pageOf(other, { kitId: mineId });
		expect(clean).toMatchObject({ canShare: true, canSubmit: true });
		expect(clean).not.toHaveProperty("heldBack");
		expect(await share(other, mineId)).not.toMatchObject({ code: "closed" });
		expect((await starting(other, mineId))?.blocked).toBeUndefined();
	});

	it("is held back by one item of it, also reworded, retyped or in a remix of a remix, its maker's own too", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker, FOUR);
		await add(other, kitId);
		const reworded = await remixOfTheirs(other, kitId, {
			added: ["Hum"],
			reworded: "Walk",
		});
		const again = await remixOfTheirs(other, reworded, { added: ["Draw"] });
		const makers = await remixOfTheirs(maker, kitId);
		const retyped = await remixed(other, kitId);
		await takeDown(maker, kitId, {
			itemKey: await keyOf(maker, kitId, "Walk"),
		});
		await lift(maker, kitId);

		for (const [u, id, name] of [
			[other, reworded, "My Walk"],
			[other, again, "My Walk"],
			[maker, makers, "Walk"],
			[other, retyped, "Walk"],
		] as const) {
			const page = await pageOf(u, { kitId: id });
			expect(page).toMatchObject({ heldBack: { items: [name] } });
			expect(page).not.toMatchObject({ heldBack: { name: true } });
			expect(await share(u, id)).toMatchObject({ code: "closed" });
		}
		expect((await starting(maker, makers))?.blocked).toBe("item_taken_down");
		await cutTo(maker, makers, (name) => name !== "Walk");
		expect((await starting(maker, makers))?.blocked).toBeUndefined();
		await cutTo(other, again, (name) => name !== "My Walk");
		expect(await share(other, again)).not.toMatchObject({ code: "closed" });
	});

	it.each([
		["the kit", undefined, { forWhen: true, name: true }],
		["one item of it", "Walk", {}],
	])(
		"is held back when %s goes, also once the remix between them is deleted",
		async (_, item, lines) => {
			const { maker, other } = await setUp();
			await declareAge(other);
			const kitId = await listed(maker, FOUR);
			await add(other, kitId);
			const between = await remixOfTheirs(other, kitId, {
				added: ["Hum"],
				reworded: "Walk",
			});
			const last = await remixOfTheirs(other, between, { added: ["Draw"] });
			await removeCopy(other, between);
			expect(await kitRow(other, between)).toBeNull();
			await takeDown(maker, kitId, {
				itemKey: item && (await keyOf(maker, kitId, item)),
			});

			const { heldBack } = (await pageOf(other, { kitId: last })) as {
				heldBack?: { items: string[] };
			};
			expect(heldBack).toEqual({
				...lines,
				items: item
					? ["My Walk"]
					: ["My Walk", "Call a friend", "Make tea", "Stretch"],
			});
			expect(await share(other, last)).toMatchObject({ code: "closed" });
			expect((await starting(other, last))?.blocked).toBe("item_taken_down");
		}
	);

	it("saves without an item taken down while they were making it, and not at all with too few left", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker, FOUR);
		await add(other, kitId);
		const itemKey = await keyOf(maker, kitId, "Walk");
		// Only their copy still has it, so the kit stays up and can be remixed.
		await dropAndApprove(maker, kitId, "Walk");
		const draft = await draftOf(other, kitId);
		const [walk, ...rest] = draft.items;
		if (walk?.name !== "Walk") {
			throw new Error("not drafted");
		}
		await takeDown(maker, kitId, { itemKey });

		const saved = await saveRemix(other, {
			...draft,
			items: [{ ...walk, name: "My walk" }, ...rest],
		});
		if (!saved.ok) {
			throw new Error(saved.code);
		}
		expect(await itemNames(other, saved.kitId)).toEqual([
			"Call a friend",
			"Make tea",
			"Stretch",
		]);
		expect(await pageOf(other, { kitId: saved.kitId })).toMatchObject({
			canShare: true,
		});
		expect(
			await saveRemix(other, { ...draft, items: draft.items.slice(0, 3) })
		).toMatchObject({ code: "unavailable" });
	});

	it("isn't approved when it was in review already", async () => {
		const { maker, other } = await setUp();
		await declareAge(other);
		const kitId = await listed(maker);
		await add(other, kitId);
		const mineId = await remixOfTheirs(other, kitId);
		await submit(other, mineId);
		const reviewId = (await kitRow(other, mineId))?.pendingReviewId;
		await takeDown(maker, kitId);

		if (!reviewId) {
			throw new Error("never sent");
		}
		await expectCode(() => decide(maker, reviewId), "item_taken_down");
		await decide(maker, reviewId, {
			note: "Take out what came from the other kit",
			outcome: "changes_asked",
			reason: "something_else",
		});
		expect(await onShelf(maker)).toEqual([]);
	});
});

/** How many items someone's copy still has. */
const copyOf = (u: SeededUser, installId: Id<"kit_installs">) =>
	u.root.run(async (ctx) => {
		const install = await ctx.db.get("kit_installs", installId);
		return install?.items.filter((item) => !item.removed).length;
	});

const pausedAt = (u: SeededUser) =>
	u.root.run(
		async (ctx) =>
			(await ctx.db.query("kit_maker_standing").collect()).find(
				(standing) => standing.emotionalProfileId === u.profileId
			)?.pausedAt ?? null
	);

describe("a kit made from one that's taken down, and out already", () => {
	it("leaves the shelf and loses the item in every copy, reworded too, without pausing its maker", async () => {
		const { maker, other } = await setUp();
		await declareAge(other);
		const kitId = await listed(maker, FOUR);
		await add(other, kitId);
		const mineId = await remixOfTheirs(other, kitId, {
			added: ["Hum"],
			reworded: "Walk",
		});
		expect(await submit(other, mineId)).toMatchObject({ ok: true });
		const reviewId = (await kitRow(other, mineId))?.pendingReviewId;
		if (!reviewId) {
			throw new Error("never sent");
		}
		await decide(maker, reviewId);
		const holder = await asNewUser(3, maker.root);
		const installId = await add(holder, mineId);
		expect(await onShelf(holder)).toContain(mineId);
		expect(await copyOf(holder, installId)).toBe(5);

		await takeDown(maker, kitId, {
			itemKey: await keyOf(maker, kitId, "Walk"),
		});
		await settle(maker);

		expect(await onShelf(holder)).toEqual([]);
		expect(await kitRow(other, mineId)).toMatchObject({ shelf: "delisted" });
		expect(await copyOf(holder, installId)).toBe(4);
		expect(await notices(holder)).toMatchObject([
			{ kind: "copy_item_taken_down", kitId: mineId },
		]);
		expect(await notices(other)).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					item: "My Walk",
					kind: "item_taken_down",
					kitId: mineId,
					reason: WHY.reason,
				}),
			])
		);
		expect(
			(await notices(other)).find(({ kitId: of }) => of === mineId)
		).not.toHaveProperty("note");
		expect(await pausedAt(maker)).toEqual(expect.any(Number));
		expect(await pausedAt(other)).toBeNull();
		expect(await copiesLeft(maker)).toMatchObject({ purges: 0 });
	});

	it("opens by no link, and its copies keep only what its maker added", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const mineId = await remixOfTheirs(other, kitId);
		const holder = await asNewUser(3, maker.root);
		const installId = await addByLink(other, holder, mineId);
		const stranger = await asNewUser(4, maker.root);
		expect(await pageOf(stranger, { shareId: SHARE_ID })).not.toEqual({
			kind: "closed",
		});

		await takeDown(maker, kitId);
		await settle(maker);

		expect(await pageOf(stranger, { shareId: SHARE_ID })).toEqual({
			kind: "closed",
		});
		expect(await kitRow(other, mineId)).toMatchObject({ shelf: "delisted" });
		expect(await copyOf(holder, installId)).toBe(3);
	});

	it("is delisted for the kit's name alone, and stays as it is when only its maker ever had it", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const mineId = await remixOfTheirs(other, kitId);
		await cutTo(other, mineId, (name) =>
			["Hum", "Draw", "Sit outside"].includes(name)
		);
		const holder = await asNewUser(3, maker.root);
		const installId = await addByLink(other, holder, mineId);
		const privateId = await remixOfTheirs(other, kitId);

		await takeDown(maker, kitId);
		await settle(maker);

		expect(await kitRow(other, mineId)).toMatchObject({ shelf: "delisted" });
		expect(await copyOf(holder, installId)).toBe(3);
		expect(await kitRow(other, privateId)).toMatchObject({ shelf: "none" });
		expect(await itemNames(other, privateId)).toHaveLength(6);
	});
	it("is delisted for the name its link still opens, whatever its maker saved since and never sent", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const mineId = await remixOfTheirs(other, kitId);
		const own = (name: string) => ["Hum", "Draw", "Sit outside"].includes(name);
		await cutTo(other, mineId, own);
		expect(await share(other, mineId)).toMatchObject({ ok: true });
		expect(
			await cutTo(other, mineId, own, {
				forWhen: "For when it rains",
				name: "Mine alone",
			})
		).toMatchObject({ ok: true });
		const remixes = async () =>
			(await admin(maker).query(api.admin.kitRemixes.list, { kitId })).remixes;

		await takeDown(maker, kitId);
		expect(await remixes()).toMatchObject([{ carries: true, id: mineId }]);
		await settle(maker);

		// Delisted, a link opens nothing (`linkedKit`).
		expect(await kitRow(other, mineId)).toMatchObject({ shelf: "delisted" });
	});

	it("loses the item under the key a remix between them gave it, whichever of the two is looked at first", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker, FOUR);
		await add(other, kitId);
		// The same words, typed again: under keys of its own.
		const retyped = await remixed(other, kitId);
		expect(await share(other, retyped)).toMatchObject({ ok: true });
		const last = await remixOfTheirs(other, retyped, {
			added: ["Draw"],
			reworded: "Walk",
		});
		const holder = await asNewUser(3, maker.root);
		const installId = await addByLink(other, holder, last);
		const had = await copyOf(holder, installId);

		await takeDown(maker, kitId, {
			itemKey: await keyOf(maker, kitId, "Walk"),
		});
		await settle(maker);

		expect((await kitRow(other, retyped))?.itemsTakenDown).toHaveLength(1);
		expect((await kitRow(other, last))?.itemsTakenDown).toEqual(
			(await kitRow(other, retyped))?.itemsTakenDown
		);
		expect(await kitRow(other, last)).toMatchObject({ shelf: "delisted" });
		expect(await copyOf(holder, installId)).toBe((had ?? 0) - 1);
	});

	it("never pauses its maker, however many of their kits it delists", async () => {
		const { maker, other } = await setUp();
		await declareAge(other);
		const kitId = await listed(maker, FOUR);
		await add(other, kitId);
		const theirs: Id<"kits">[] = [];
		for (const added of ["Hum", "Draw", "Sit outside"]) {
			const id = await remixOfTheirs(other, kitId, { added: [added] });
			expect(await share(other, id)).toMatchObject({ ok: true });
			theirs.push(id);
		}

		await takeDown(maker, kitId, {
			itemKey: await keyOf(maker, kitId, "Walk"),
		});
		await settle(maker);

		for (const id of theirs) {
			expect(await kitRow(other, id)).toMatchObject({ shelf: "delisted" });
		}
		expect(await pausedAt(other)).toBeNull();
		// Nor do they count later, with one that's of their own doing.
		const ownId = await listed(other);
		await delist(maker, ownId);
		expect(await pausedAt(other)).toBeNull();
	});

	it("is listed for staff on the kit's page, a remix of a remix too, but never one only its maker had", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker, FOUR);
		await add(other, kitId);
		const mineId = await remixOfTheirs(other, kitId, { added: ["Hum"] });
		expect(await share(other, mineId)).toMatchObject({ ok: true });
		const againId = await remixOfTheirs(other, mineId, { added: ["Draw"] });
		expect(await share(other, againId)).toMatchObject({ ok: true });
		await remixOfTheirs(other, kitId);
		const remixes = async (of: string = kitId) =>
			(await admin(maker).query(api.admin.kitRemixes.list, { kitId: of }))
				.remixes;

		expect(await remixes()).toEqual([
			expect.objectContaining({ direct: false, id: againId }),
			{
				credit: { firstName: "Ama", kind: "person" },
				direct: true,
				id: mineId,
				makerType: "user",
				name: "Exam night",
				state: "link_only",
			},
		]);
		expect(await remixes(mineId)).toMatchObject([
			{ direct: true, id: againId },
		]);
		expect(await remixes("nothing")).toEqual([]);

		await takeDown(maker, kitId, {
			itemKey: await keyOf(maker, kitId, "Walk"),
		});
		await settle(maker);
		expect(await remixes()).toMatchObject([
			{ id: againId },
			{ carries: true, id: mineId, state: "delisted" },
		]);
	});
});

describe("a pause by hand", () => {
	it("takes over one the delistings gave, so a dismissed report doesn't lift it", async () => {
		const { maker, other } = await setUp();
		const kits: Id<"kits">[] = [];
		for (const name of ["One", "Two", "Three"]) {
			kits.push(await listed(maker, { name }));
		}
		const [first, second, third] = kits as [Id<"kits">, Id<"kits">, Id<"kits">];
		await delist(maker, first);
		await delist(maker, second);
		const caseId = await report(other, third);
		const paused = async () =>
			(await admin(maker).query(api.admin.kits.get, { kitId: third }))?.maker;
		expect(await paused()).toMatchObject({
			paused: true,
			pausedFor: "delistings",
		});

		await pause(maker, third);
		expect(await paused()).toMatchObject({ paused: true });
		expect(await paused()).not.toMatchObject({ pausedFor: "delistings" });
		await expectCode(() => pause(maker, third), "already_paused");
		await admin(maker).mutation(api.admin.kitReports.dismiss, { caseId });

		expect((await starting(maker, third))?.blocked).toBe("maker_paused");
		expect(await audited(maker)).toEqual([
			"kit_delist",
			"kit_delist",
			"kit_maker_pause",
			"kit_report_dismiss",
		]);
		expect(
			(await notices(maker)).filter(({ kind }) => kind === "submissions_paused")
		).toHaveLength(1);
	});

	it("holds back submissions until it's lifted, and leaves earlier delistings behind", async () => {
		const { maker } = await setUp();
		const kits: Id<"kits">[] = [];
		for (const name of ["One", "Two", "Three"]) {
			kits.push(await listed(maker, { name }));
		}
		const [first, second, third] = kits as [Id<"kits">, Id<"kits">, Id<"kits">];
		await delist(maker, first);
		await delist(maker, second);
		await pause(maker, third);
		await expectCode(() => pause(maker, third), "already_paused");
		expect((await starting(maker, third))?.blocked).toBe("maker_paused");

		vi.setSystemTime(NOW + 1000);
		await lift(maker, third);
		await expectCode(() => lift(maker, third), "not_paused");
		expect((await notices(maker)).map(({ kind }) => kind)).not.toContain(
			"submissions_paused"
		);
		vi.setSystemTime(NOW + 2000);
		// The third in 90 days, but the first since.
		await delist(maker, third);
		const page = await admin(maker).query(api.admin.kits.get, {
			kitId: third,
		});
		expect(page?.maker).toMatchObject({
			liftedAt: NOW + 1000,
			paused: false,
		});
		expect(await audited(maker)).toEqual([
			"kit_delist",
			"kit_delist",
			"kit_maker_pause",
			"kit_maker_lift",
			"kit_delist",
		]);
	});
});
