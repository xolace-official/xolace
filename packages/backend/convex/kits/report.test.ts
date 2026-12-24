// @vitest-environment edge-runtime
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { shownTools } from "./installItems";
import {
	add,
	addByLink,
	admin,
	decide,
	edit,
	KIT,
	listed,
	made,
	NOW,
	pageOf,
	plain,
	remixed,
	setUp,
	submit,
	submitted,
} from "./review.helpers";

/**
 * Reporting a kit, and what an admin decides (#1247): from the reporter's side,
 * its maker's, a holder's and the team's.
 */

const h = vi.hoisted(() => ({
	captured: [] as unknown[],
	emails: [] as { html: string; subject: string; text: string; to: string }[],
}));
const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_: unknown, event: unknown) => {
			h.captured.push(event);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../outreach/email/resend", async (orig) => ({
	...(await orig<typeof import("../outreach/email/resend")>()),
	resendClient: () => ({
		sendEmail: (_: unknown, email: (typeof h.emails)[number]) => {
			h.emails.push(email);
			return Promise.resolve("email_1");
		},
	}),
}));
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

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SECRET = "report-secret-for-tests";
const SHARE_ID = "a".repeat(24);

beforeEach(() => {
	h.captured.length = 0;
	h.emails.length = 0;
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	vi.stubEnv("KIT_REPORT_SECRET", SECRET);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

type SendArgs = FunctionArgs<typeof api.kits.report.send>;

const report = (
	u: SeededUser,
	kitId: string,
	reason: SendArgs["reason"] = "self_harm",
	more: Partial<SendArgs> = {}
) =>
	u.t.mutation(api.kits.report.send, {
		kitId,
		reason,
		surface: "page",
		...more,
	});

const cases = (u: SeededUser, n?: number) =>
	admin(u, n).query(api.admin.kitReports.listCases, {});

async function openCase(u: SeededUser): Promise<Id<"kit_report_cases">> {
	const [row] = await cases(u);
	if (!row) {
		throw new Error("no case");
	}
	return row.id;
}

const dismiss = async (u: SeededUser) =>
	await admin(u).mutation(api.admin.kitReports.dismiss, {
		caseId: await openCase(u),
	});

const WHY = { note: "Take the claim out", reason: "health_claim" } as const;

const uphold = async (u: SeededUser) =>
	await admin(u).mutation(api.admin.kitReports.uphold, {
		...WHY,
		caseId: await openCase(u),
	});

const delist = (u: SeededUser, kitId: Id<"kits">) =>
	admin(u).mutation(api.admin.kitReports.delist, { ...WHY, kitId });

const relist = (u: SeededUser, kitId: Id<"kits">, n?: number) =>
	admin(u, n).mutation(api.admin.kitReports.relist, { kitId });

const notices = (u: SeededUser) => u.t.query(api.kits.notices.list, {});
const kinds = async (u: SeededUser) =>
	(await notices(u)).map(({ kind }) => kind);
const kitRow = (u: SeededUser, kitId: Id<"kits">) =>
	u.root.run((ctx) => ctx.db.get("kits", kitId));
const stateOf = async (u: SeededUser) =>
	(await u.t.query(api.kits.mine.made, {}))?.map(({ state }) => state);
const audited = (u: SeededUser) =>
	u.root.run(async (ctx) =>
		(await ctx.db.query("admin_audit_log").collect()).map(
			({ action }) => action
		)
	);
const onShelf = async (u: SeededUser) =>
	(await u.t.query(api.kits.shelf.forNeed, { need: "exams" }))?.map(
		({ id }) => id
	) ?? [];
const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);
const newVersion = async (u: SeededUser, kitId: Id<"kits">, name: string) => {
	await edit(u, kitId, name);
	await submit(u, kitId);
	const id = (await kitRow(u, kitId))?.pendingReviewId;
	if (!id) {
		throw new Error("not sent");
	}
	return id;
};

/** What of a holder's copy the model may read. */
const forTheModel = (u: SeededUser, installId: Id<"kit_installs">) =>
	u.root.run(async (ctx) => {
		const install = await ctx.db.get("kit_installs", installId);
		const tools = await Promise.all(
			(install?.items ?? []).map(({ toolId }) =>
				ctx.db.get("memory_items", toolId)
			)
		);
		const shown = await shownTools(
			ctx,
			tools.filter((tool) => tool !== null)
		);
		return shown.filter(({ keptFromAi }) => !keptFromAi).length;
	});

describe("a serious report", () => {
	it("takes the kit off the shelf at once, and leaves the copies people have", async () => {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		const installId = await add(third, kitId);
		h.captured.length = 0;

		expect(await report(other, kitId)).toEqual({ ok: true });

		expect(await onShelf(other)).toEqual([]);
		expect(await pageOf(other, { kitId })).toEqual({ kind: "closed" });
		expect((await pageOf(third, { kitId })).kind).not.toBe("closed");
		expect(await forTheModel(third, installId)).toBe(0);
		expect(h.captured).toEqual([]);
	});

	it("tells the maker it's being looked at: not why, and not by whom", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await maker.t.mutation(api.kits.notices.markSeen, {
			noticeIds: (await notices(maker)).map(({ id }) => id),
		});
		await report(other, kitId);

		const [notice, ...more] = await notices(maker);
		expect(more).toEqual([]);
		expect(notice).toMatchObject({ kind: "delisted_by_report" });
		expect(notice?.reason).toBeUndefined();
		const page = await pageOf(maker, { kitId });
		expect(page).toMatchObject({ canEdit: true, delisted: { by: "report" } });
		expect(JSON.stringify([notice, page])).not.toContain(other.profileId);
		expect(await stateOf(maker)).toEqual(["delisted"]);
	});

	it("goes first in admin, due in a day, and never says who", async () => {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const mild = await listed(maker);
		const serious = await listed(maker, { name: "Late nights" });
		await report(other, mild, "medical_claims");
		await report(other, serious, "eating_disorders", { surface: "shelf" });
		await report(third, serious, "harassment");
		// The same person again is still one person.
		await report(third, serious, "something_else", { spam: true });

		const rows = await cases(maker);
		expect(rows).toMatchObject([
			{ dueAt: NOW + DAY, name: "Late nights", reports: 2, serious: true },
			{ dueAt: NOW + 3 * DAY, name: "Exam night", reports: 1, serious: false },
		]);
		expect(await onShelf(other)).toEqual([mild]);
		const opened = await admin(maker).query(api.admin.kitReports.openCase, {
			caseId: rows[0]?.id ?? "",
		});
		expect(opened?.list).toMatchObject([
			{ reason: "something_else", spam: true, surface: "page" },
			{ reason: "eating_disorders", surface: "shelf" },
		]);
		const text = JSON.stringify([rows, opened]);
		expect(text).not.toContain(other.profileId);
		expect(text).not.toContain(third.profileId);
	});

	it("emails the team once a case, without the kit's name", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		vi.stubEnv("EMAIL_TEST_MODE", "false");
		vi.stubEnv("ESCALATION_ALERT_TO", "safety@xolaceinc.com");
		vi.stubEnv("ADMIN_APP_URL", "https://admin.xolaceinc.com/");
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		await report(other, kitId, "medical_claims");
		await report(other, kitId, "child_safety");
		await report(third, kitId, "self_harm");
		await settle(maker);

		expect(h.emails).toHaveLength(1);
		const [email] = h.emails;
		expect(email?.to).toBe("safety@xolaceinc.com");
		expect(email?.text).toContain("Child safety");
		expect(email?.text).toContain(
			`https://admin.xolaceinc.com/kits/reports/${await openCase(maker)}`
		);
		expect(JSON.stringify(email)).not.toContain("Exam night");
	});
});

describe("deciding a report", () => {
	it("dismissed: the kit is back in its place, and nothing counts against its maker", async () => {
		const { maker, other } = await setUp();
		const holder = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		const installId = await add(holder, kitId);
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelfRank: 4 })
		);
		vi.setSystemTime(NOW + HOUR);
		await report(other, kitId);
		await dismiss(maker);

		expect(await kitRow(maker, kitId)).toMatchObject({
			listedAt: NOW,
			shelf: "listed",
			shelfRank: 4,
		});
		expect(await onShelf(other)).toEqual([kitId]);
		expect(await forTheModel(holder, installId)).toBe(3);
		expect((await kinds(maker))[0]).toBe("relisted");
		const [told] = await notices(other);
		expect(told).toMatchObject({
			kind: "report_looked_at",
			kitName: "Exam night",
		});
		expect(told?.reason).toBeUndefined();
		expect(await cases(maker)).toEqual([]);
		const page = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(page?.maker.delistedAt).toEqual([]);
		expect(page?.reports).toMatchObject([{ state: "dismissed" }]);
		expect(await audited(maker)).toEqual(["kit_report_dismiss"]);
	});

	it("upheld: its maker reads why, fixes it, and a review puts it back", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		vi.setSystemTime(NOW + HOUR);
		await report(other, kitId, "medical_claims");
		expect(await onShelf(other)).toEqual([kitId]);
		await uphold(maker);

		expect((await notices(maker))[0]).toMatchObject({
			...WHY,
			kind: "delisted",
		});
		expect(await kinds(other)).toEqual(["report_looked_at"]);
		expect(await pageOf(maker, { kitId })).toMatchObject({
			delisted: { by: "team", ...WHY },
		});
		// As it was, it can't be sent again.
		expect(await submit(maker, kitId)).toMatchObject({ ok: false });

		const fix = await newVersion(maker, kitId, "Walk far");
		expect(await stateOf(maker)).toEqual(["in_review"]);
		expect(await onShelf(other)).toEqual([]);
		const opened = await admin(maker).query(api.admin.kits.openReview, {
			reviewId: fix,
		});
		expect(opened).toMatchObject({
			diff: { items: [{ change: "changed", was: { name: "Walk" } }] },
			review: { kind: "fix" },
		});
		await decide(maker, fix);

		expect(await onShelf(other)).toEqual([kitId]);
		expect((await kitRow(maker, kitId))?.listedAt).toBe(NOW);
		expect((await kinds(maker))[0]).toBe("relisted");
		expect(await audited(maker)).toEqual(["kit_report_uphold"]);
	});

	it("keeps what was wrong with the old version from the model, and not the fix", async () => {
		const { maker, other } = await setUp();
		const holder = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		const installId = await add(holder, kitId);
		await report(other, kitId);
		await uphold(maker);
		await decide(maker, await newVersion(maker, kitId, "Walk far"));

		expect(await forTheModel(holder, installId)).toBe(0);
		await holder.t.mutation(api.kits.install.applyUpdate, {
			installId,
			version: 2,
		});
		expect(await forTheModel(holder, installId)).toBe(3);
	});

	it("can't be got round by making their own from a copy, before or after the fix", async () => {
		const { maker, other } = await setUp();
		const holder = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		const installId = await add(holder, kitId);
		const page = async () => {
			const read = await pageOf(holder, { kitId });
			return read.kind === "closed" ? null : read;
		};
		const itemKey = (await page())?.kit.items[0]?.itemKey ?? "";
		await holder.t.mutation(api.kits.install.removeItem, {
			installId,
			itemKey,
		});
		const starts = () =>
			holder.t.query(internal.kits.make.draftInput, {
				forWhen: "",
				from: "remix",
				needs: [],
				now: NOW,
				remixOfKitId: kitId,
			});
		expect((await page())?.canRemix).toBe(true);

		await report(other, kitId);
		const closed = { code: "closed", ok: false };
		expect(await starts()).toEqual(closed);
		await expect(remixed(holder, kitId)).rejects.toThrow("closed");
		expect((await page())?.canRemix).toBeUndefined();
		await uphold(maker);
		await decide(maker, await newVersion(maker, kitId, "Walk far"));
		expect(await starts()).toEqual(closed);

		await holder.t.mutation(api.kits.install.applyUpdate, {
			installId,
			version: 2,
		});
		expect((await page())?.canRemix).toBe(true);
		const begun = await starts();
		expect(begun.ok && begun.tools.map(({ name }) => name)).toEqual([
			"Walk far",
			"Call a friend",
			"Make tea",
		]);
	});

	it("can't be got round by its maker making another from it, until it's back", async () => {
		const { maker, other } = await setUp();
		const four = ["Walk", "Call a friend", "Make tea", "Skip dinner"];
		const kitId = await listed(maker, { items: four.map((n) => plain(n)) });
		const starts = () =>
			maker.t.query(internal.kits.make.draftInput, {
				forWhen: "",
				from: "remix",
				needs: [],
				now: NOW,
				remixOfKitId: kitId,
			});
		const closed = { code: "closed", ok: false };
		expect(await starts()).toMatchObject({ ok: true });

		await report(other, kitId);
		expect(await starts()).toEqual(closed);
		await expect(remixed(maker, kitId)).rejects.toThrow("closed");
		const page = await pageOf(maker, { kitId });
		expect(page.kind !== "closed" && page.canRemix).toBeUndefined();

		// What they've saved since is no way round it either: nobody checked it.
		await uphold(maker);
		const editing = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			items: (editing?.items ?? [])
				.filter(({ name }) => name !== "Skip dinner")
				.map(({ itemKey, name }) => ({ ...plain(name), itemKey })),
			kitId,
			versionId: editing?.versionId ?? "",
		});
		expect(await starts()).toEqual(closed);
		await expect(remixed(maker, kitId)).rejects.toThrow("closed");

		await submit(maker, kitId);
		const fix = (await kitRow(maker, kitId))?.pendingReviewId;
		await decide(maker, fix as Id<"kit_reviews">);
		const begun = await starts();
		expect(begun.ok && begun.tools.map(({ name }) => name)).toEqual([
			"Walk",
			"Call a friend",
			"Make tea",
		]);
		await expect(remixed(maker, kitId)).resolves.toBeTruthy();
	});

	it("leaves an item the fix took out of what they start their own from", async () => {
		const { maker, other } = await setUp();
		const holder = await asNewUser(3, maker.root);
		const four = ["Walk", "Call a friend", "Make tea", "Skip dinner"];
		const kitId = await listed(maker, { items: four.map((n) => plain(n)) });
		const installId = await add(holder, kitId);
		await report(other, kitId);
		await uphold(maker);
		const editing = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			items: (editing?.items ?? [])
				.filter(({ name }) => name !== "Skip dinner")
				.map(({ itemKey, name }) => ({ ...plain(name), itemKey })),
			kitId,
			versionId: editing?.versionId ?? "",
		});
		await submit(maker, kitId);
		const fix = (await kitRow(maker, kitId))?.pendingReviewId;
		await decide(maker, fix as Id<"kit_reviews">);
		await holder.t.mutation(api.kits.install.applyUpdate, {
			installId,
			version: 2,
		});

		const page = await pageOf(holder, { kitId });
		expect(page.kind !== "closed" && page.kit.items).toHaveLength(4);
		const begun = await holder.t.query(internal.kits.make.draftInput, {
			forWhen: "",
			from: "remix",
			needs: [],
			now: NOW,
			remixOfKitId: kitId,
		});
		expect(begun.ok && begun.tools.map(({ name }) => name)).toEqual(
			four.slice(0, 3)
		);
	});

	it("comes before a fix, and before Relist", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await report(other, kitId);
		const fix = await newVersion(maker, kitId, "Walk far");

		await expectCode(() => decide(maker, fix), "report_open");
		await expectCode(() => relist(maker, kitId), "report_open");
		await dismiss(maker);
		// Back on the shelf as it was, and the change waits as any other would.
		expect(await onShelf(other)).toEqual([kitId]);
		await decide(maker, fix);
		expect((await kinds(maker))[0]).toBe("update_approved");
	});

	it("is another admin's when they entered the kit", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId);
		await maker.root.run(async (ctx) => {
			const review = await ctx.db.get("kit_reviews", reviewId);
			await ctx.db.patch("kit_reviews", reviewId, {
				enteredBy: review?.decidedBy,
			});
		});
		await report(other, kitId);
		await expectCode(() => dismiss(maker), "own_kit");
		await expectCode(() => uphold(maker), "own_kit");
		const [own] = await cases(maker);
		expect(own).toMatchObject({ own: true, reasons: [], reports: 1 });
		const caseId = own?.id ?? "";
		const open = (n?: number) =>
			admin(maker, n).query(api.admin.kitReports.openCase, { caseId });
		expect(await open()).toMatchObject({ list: [], own: true, reports: 1 });
		expect(await open(8)).toMatchObject({
			list: [{ reason: "self_harm" }],
			own: false,
		});
	});

	it("stays on the kit's page, however many were dismissed before it", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await maker.root.run(async (ctx) => {
			for (let day = 1; day <= 25; day += 1) {
				await ctx.db.insert("kit_report_cases", {
					dueAt: NOW - day * DAY,
					kitId,
					openedAt: NOW - day * DAY,
					serious: false,
					state: "dismissed",
				});
			}
		});
		await report(other, kitId);

		const staff = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(staff?.reports[0]).toMatchObject({ openedAt: NOW, state: "open" });
	});
});

describe("a kit shared by link", () => {
	it("closes until it's relisted, and staff never see what its maker saved since", async () => {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await made(maker);
		await addByLink(maker, other, kitId);
		await edit(maker, kitId, "Text Kofi");
		await maker.root.run(async (ctx) => {
			const [first] = await ctx.db.query("kit_versions").collect();
			if (first) {
				await ctx.db.patch("kit_versions", first._id, { sentAt: NOW });
			}
		});

		await report(third, kitId, "self_harm", {
			kitId: undefined,
			shareId: SHARE_ID,
		});

		expect(await pageOf(third, { shareId: SHARE_ID })).toEqual({
			kind: "closed",
		});
		const staff = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(staff?.delisting).toMatchObject({ from: "none" });
		expect(JSON.stringify([staff, await cases(maker)])).not.toContain("Kofi");
		expect(await pageOf(maker, { kitId })).toMatchObject({
			delisted: { by: "report", linkOnly: true },
		});

		await dismiss(maker);
		expect((await pageOf(third, { shareId: SHARE_ID })).kind).toBe("link_only");
		const page = await pageOf(maker, { kitId });
		expect(page.kind !== "closed" && page.kit.items[0]?.name).toBe("Text Kofi");
	});
});

describe("a review that waited when a report took the kit down", () => {
	const reviewOf = async (u: SeededUser, kitId: Id<"kits">) => {
		const page = await pageOf(u, { kitId });
		return page.kind === "closed" ? "closed" : page.review?.state;
	};

	it("waits again once the report is dismissed, due when it was, and can be approved", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const update = await newVersion(maker, kitId, "Walk far");
		const queue = () => admin(maker).query(api.admin.kits.listQueue, {});
		const [before] = await queue();
		vi.setSystemTime(NOW + HOUR);
		await report(other, kitId);
		expect(await queue()).toEqual([]);

		await dismiss(maker);
		expect(await queue()).toEqual([before]);
		expect(await reviewOf(maker, kitId)).toBe("update_waiting");
		await decide(maker, update);
		expect((await kinds(maker))[0]).toBe("update_approved");
		const page = await pageOf(other, { kitId });
		expect(page.kind !== "closed" && page.kit.items[0]?.name).toBe("Walk far");
	});

	it("comes back for a kit only shared by link, on its first way to the shelf", async () => {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await made(maker);
		await addByLink(maker, other, kitId);
		await submit(maker, kitId);
		await report(third, kitId, "self_harm", {
			kitId: undefined,
			shareId: SHARE_ID,
		});
		expect(await reviewOf(maker, kitId)).toBeUndefined();

		await dismiss(maker);
		expect(await reviewOf(maker, kitId)).toBe("waiting");
		await decide(maker, (await kitRow(maker, kitId))?.pendingReviewId as never);
		expect(await onShelf(third)).toEqual([kitId]);
	});

	it("doesn't once its maker has changed the kit, which they send themselves", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await newVersion(maker, kitId, "Walk far");
		vi.setSystemTime(NOW + HOUR);
		await report(other, kitId);
		vi.setSystemTime(NOW + 2 * HOUR);
		await edit(maker, kitId, "Walk home");
		await dismiss(maker);

		expect(await reviewOf(maker, kitId)).toBeUndefined();
		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("doesn't once they sent it as the fix and took that back", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await newVersion(maker, kitId, "Walk far");
		vi.setSystemTime(NOW + HOUR);
		await report(other, kitId);
		await submit(maker, kitId);
		await maker.t.mutation(api.kits.review.takeBack, { kitId });
		await dismiss(maker);

		expect(await reviewOf(maker, kitId)).toBeUndefined();
	});
});

describe("delistings and their maker", () => {
	it("pauses submissions at three in 90 days, and a dismissed report lifts that", async () => {
		const { maker, other } = await setUp();
		const ids = [
			await listed(maker),
			await listed(maker, { name: "Two" }),
			await listed(maker, { name: "Three" }),
			await listed(maker, { name: "Four" }),
		] as const;
		await delist(maker, ids[0]);
		vi.setSystemTime(NOW + 91 * DAY);
		await delist(maker, ids[1]);
		await delist(maker, ids[2]);
		expect(await kinds(maker)).not.toContain("submissions_paused");

		await report(other, ids[3]);
		expect(await kinds(maker)).toContain("submissions_paused");
		const drafted = await made(maker, { name: "Five" });
		expect(await submit(maker, drafted)).toMatchObject({
			code: "maker_paused",
			ok: false,
		});

		await dismiss(maker);
		expect(await kinds(maker)).not.toContain("submissions_paused");
		expect(await submit(maker, drafted)).toMatchObject({ ok: true });
	});

	it("keeps a pause they earned when a later report is dismissed", async () => {
		const { maker, other } = await setUp();
		const last = await listed(maker);
		for (const name of ["Two", "Three", "Four"]) {
			await delist(maker, await listed(maker, { name }));
		}
		vi.setSystemTime(NOW + 95 * DAY);
		await report(other, last);
		await dismiss(maker);

		expect(await kinds(maker)).toContain("submissions_paused");
		const drafted = await made(maker, { name: "Five" });
		expect(await submit(maker, drafted)).toMatchObject({
			code: "maker_paused",
		});
	});

	it("leave none of the team's words to them once they erase their data", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await delist(maker, kitId);
		await maker.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: maker.profileId,
		});
		await settle(maker);

		const staff = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(staff?.delisting).toMatchObject({ reason: WHY.reason });
		expect(JSON.stringify(staff)).not.toContain(WHY.note);
	});

	it("give back the appeal they had waiting", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		const update = await newVersion(maker, kitId, "Walk far");
		await decide(maker, update, {
			note: "Says cure",
			outcome: "rejected",
			reason: "health_claim",
		});
		const appeal = () =>
			maker.t.action(api.kits.review.appeal, { kitId, note: "It doesn't" });
		expect(await appeal()).toMatchObject({ ok: true });
		await delist(maker, kitId);
		await relist(maker, kitId);

		expect(await pageOf(maker, { kitId })).toMatchObject({
			review: { state: "appeal_waiting" },
		});
		expect(await audited(maker)).toEqual(["kit_delist", "kit_relist"]);
	});

	it("leaves a kit whose maker is gone off the shelf for good", async () => {
		const { maker, other } = await setUp();
		const holder = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		await add(holder, kitId);
		await delist(maker, kitId);
		await maker.root.run((ctx) =>
			ctx.db.patch("users", maker.userId, { accountStatus: "purging" })
		);
		await maker.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: maker.userId,
		});
		await settle(maker);

		await relist(other, kitId);
		expect(await onShelf(other)).toEqual([]);
		expect((await pageOf(holder, { kitId })).kind).not.toBe("closed");
	});
});

describe("whoever reports", () => {
	it("can hide the kit, from the shelf and for themselves alone", async () => {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		await report(other, kitId, "medical_claims");
		expect(await other.t.mutation(api.kits.report.hide, { kitId })).toEqual({
			ok: true,
		});

		expect(await onShelf(other)).toEqual([]);
		expect(await onShelf(third)).toEqual([kitId]);
		expect((await pageOf(other, { kitId })).kind).not.toBe("closed");
	});

	it("can't report their own kit, one nobody was sent, or more than the day allows", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const draft = await made(maker, { name: "Mine" });
		const closed = { code: "closed", ok: false };
		expect(await report(maker, kitId)).toEqual(closed);
		expect(await report(other, draft)).toEqual(closed);
		expect(await report(other, "nonsense")).toEqual(closed);
		expect(await report(other, kitId, "harassment", { spam: true })).toEqual({
			code: "invalid",
			ok: false,
		});

		for (let sent = 0; sent < 18; sent += 1) {
			await report(other, kitId, "medical_claims");
		}
		expect(await report(other, kitId)).toEqual({ code: "too_many", ok: false });
		expect(await onShelf(other)).toEqual([kitId]);
	});

	it("is forgotten when they erase their data, and their report still stands", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await report(other, kitId);
		await other.t.mutation(api.kits.report.hide, { kitId });
		await other.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: other.profileId,
		});
		await settle(other);

		expect(await cases(maker)).toMatchObject([{ reports: 1 }]);
		await dismiss(maker);
		expect(await kinds(other)).toEqual([]);
		expect(await onShelf(other)).toEqual([kitId]);
	});
});

describe("the web page's report form", () => {
	const post = (u: SeededUser, body: unknown, visitor = "203.0.113.7") =>
		u.root.fetch("/kits/report", {
			body: JSON.stringify(body),
			headers: {
				Authorization: `Bearer ${SECRET}`,
				"X-Visitor-Ip": visitor,
			},
			method: "POST",
		});
	const shared = async () => {
		const users = await setUp();
		const kitId = await listed(users.maker);
		await users.maker.root.run(async (ctx) => {
			await ctx.db.insert("kit_links", {
				createdAt: NOW,
				kitId,
				shareId: SHARE_ID,
			});
			await ctx.db.patch("kits", kitId, { linkedAt: NOW });
		});
		return { ...users, kitId };
	};
	const BODY = {
		email: "ama@example.com",
		id: SHARE_ID,
		note: " It says skip meals ",
		reason: "medical_claims",
	};

	it("keeps an email to answer, and what they wrote, until the case is decided", async () => {
		const { maker } = await shared();
		const sent = await post(maker, BODY);
		expect(sent.status).toBe(200);
		expect(await sent.json()).toEqual({ ok: true });

		const caseId = await openCase(maker);
		const read = () =>
			admin(maker).query(api.admin.kitReports.openCase, { caseId });
		expect((await read())?.list).toMatchObject([
			{
				email: "ama@example.com",
				note: "It says skip meals",
				surface: "web",
			},
		]);
		await uphold(maker);
		const [decided] = (await read())?.list ?? [];
		expect(decided).toMatchObject({ surface: "web" });
		expect(decided?.email).toBeUndefined();
		expect(decided?.note).toBeUndefined();
	});

	it("says no with a code, and to anyone without the secret nothing at all", async () => {
		const { kitId, maker } = await shared();
		const bare = await maker.root.fetch("/kits/report", {
			body: JSON.stringify(BODY),
			headers: { Authorization: "Bearer wrong" },
			method: "POST",
		});
		expect([bare.status, await bare.text()]).toEqual([401, ""]);
		for (const bad of [
			null,
			{ ...BODY, reason: "rude" },
			{ ...BODY, email: "not one" },
			{ ...BODY, note: "x".repeat(501) },
			{ ...BODY, spam: true },
		]) {
			const res = await post(maker, bad);
			expect([res.status, await res.json()]).toEqual([
				400,
				{ code: "invalid", ok: false },
			]);
		}
		const gone = await post(maker, { ...BODY, id: "b".repeat(24) });
		expect([gone.status, await gone.json()]).toEqual([
			404,
			{ code: "closed", ok: false },
		]);
		expect(await cases(maker)).toEqual([]);
		expect(await onShelf(maker)).toEqual([kitId]);
	});

	it("counts each report, and limits one visitor without stopping the next", async () => {
		const { maker } = await shared();
		for (let sent = 0; sent < 5; sent += 1) {
			expect((await post(maker, BODY)).status).toBe(200);
		}
		const over = await post(maker, BODY);
		expect([over.status, await over.json()]).toEqual([
			429,
			{ code: "too_many", ok: false },
		]);
		expect((await post(maker, BODY, "203.0.113.8")).status).toBe(200);
		expect(await cases(maker)).toMatchObject([{ reports: 6 }]);
	});

	it("still takes a report of a kit another one just took down", async () => {
		const { maker } = await shared();
		await post(maker, { ...BODY, reason: "self_harm" });
		expect((await post(maker, BODY)).status).toBe(200);
		expect(await cases(maker)).toMatchObject([{ reports: 2, serious: true }]);
	});
});

describe("content that's gone from a listed kit", () => {
	it("can be reason enough to delist it, without counting against its maker", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId);
		const contentReview = await maker.root.run(async (ctx) => {
			const kit = await ctx.db.get("kits", kitId);
			const id = await ctx.db.insert("kit_reviews", {
				dueAt: NOW + DAY,
				kind: "content_gone",
				kitId,
				makerType: "user",
				makerUserId: maker.profileId,
				state: "waiting",
				submittedAt: NOW,
				versionId: kit?.liveVersionId as Id<"kit_versions">,
			});
			await ctx.db.patch("kits", kitId, { contentReviewId: id });
			return id;
		});
		await decide(maker, contentReview, {
			note: "Swap the breathing",
			outcome: "rejected",
		});

		expect(await onShelf(other)).toEqual([]);
		expect((await notices(maker))[0]).toMatchObject({
			kind: "delisted",
			note: "Swap the breathing",
			reason: "content_gone",
		});
		const page = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(page?.maker.delistedAt).toEqual([]);
		expect(page?.reviews[0]).toMatchObject({ state: "rejected" });
		expect(await audited(maker)).toEqual(["kit_delist"]);
	});
});
