// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { banned, type FakeSignIns, fakeClerk } from "../../test/clerk.helpers";
import {
	allScheduledCalls,
	becomeXolacer,
	expectCode,
	openChat,
} from "../../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	pushNotificationsMock,
	rateLimiterMock,
	revenuecatMock,
} from "../../test/mocks.helpers";
import { must } from "../../test/must.helpers";
import {
	credentialOf,
	post,
	preview,
	tokenOf,
} from "../../test/pushRoutes.helpers";
import { heldFor } from "./hold";

/** Someone banned from chat who deletes their account and comes back (#1416). */

vi.mock("./check", (original) =>
	chatCheckMock(original<typeof import("./check")>)
);
vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../lib/rateLimits", () => rateLimiterMock());
vi.mock("../../lib/pushNotifications", (original) =>
	pushNotificationsMock(original)
);
vi.mock("../../posthog", () => posthogMock());
vi.mock("../../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../../revenuecat", () => revenuecatMock());

const NOW = Date.UTC(2026, 11, 29, 12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const YEAR = 365 * DAY;
const MINUTE = 60_000;
const KEY = "a key for tests, 32 long or more";
const CODE = /^[0-9a-f]{64}$/;

let clerk: ReturnType<typeof fakeClerk>;
let logged: string[];

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	vi.stubEnv("CHAT_BAN_RECORD_KEY", KEY);
	clerk = fakeClerk();
	logged = [];
	vi.spyOn(console, "error").mockImplementation((...said: unknown[]) => {
		logged.push(said.map(String).join(" "));
	});
	return () => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	};
});

type Root = SeededUser["root"];

/** Runs all that is due within a second. The codes are made off the fake clock. */
async function settle(root: Root) {
	for (let n = 0; n < 12; n += 1) {
		await vi.advanceTimersByTimeAsync(80);
		await root.finishInProgressScheduledFunctions();
	}
}
/** The cron's, that long after it last ran. */
async function sweepDeletions(root: Root, after = 2 * HOUR) {
	vi.setSystemTime(Date.now() + after);
	await root.mutation(internal.jobs.accountDeletion.purge, {});
	await settle(root);
}
async function deleteAccount(who: SeededUser) {
	await who.t.mutation(api.users.requestDeletion, {});
	await sweepDeletions(who.root, 0);
}
const isGone = async ({ root, userId }: SeededUser) =>
	(await root.run((ctx) => ctx.db.get("users", userId))) === null;
async function signUp(n: number, root?: Root) {
	const who = await asNewUser(n, root);
	await settle(who.root);
	return who;
}
const statusOf = ({ t }: SeededUser) => t.query(api.chat.reads.status, {});
const OPEN = { live: true };
const BANNED = { banned: true, live: true };

const codesIn = (root: Root) =>
	root.run((ctx) => ctx.db.query("moderation_ban_codes").collect());
const bansIn = (root: Root) =>
	root.run((ctx) => ctx.db.query("moderation_restrictions").collect());
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
/** The daily sweep. */
async function sweep(root: Root) {
	await root.mutation(internal.chat.moderation.retention.run, {});
	await settle(root);
}
const staff = (root: Root) => asAdmin(90, root);
const listed = async (root: Root) =>
	(
		await staff(root).query(api.admin.chatSanctions.listRestrictions, {
			now: Date.now(),
			paginationOpts: { cursor: null, numItems: 10 },
		})
	).page;
const lift = (root: Root, restrictionId: Id<"moderation_restrictions">) =>
	staff(root).mutation(api.admin.chatSanctions.lift, { restrictionId });

/** Someone who was banned 10 days ago, with this to sign in with, and whose account is gone. */
async function goneWith(signIns: FakeSignIns) {
	clerk.has(1, signIns);
	const old = await signUp(1);
	const banId = await banned(old, NOW - 10 * DAY);
	await deleteAccount(old);
	expect(await isGone(old)).toBe(true);
	expect(await codesIn(old.root)).not.toEqual([]);
	return { banId, old, root: old.root };
}
async function comesBack(n: number, root: Root, signIns: FakeSignIns) {
	clerk.has(n, signIns);
	return await signUp(n, root);
}
const reportOf = ({ profileId, root }: SeededUser) =>
	root.run((ctx) =>
		ctx.db.insert("moderation_reports", {
			createdAt: Date.now(),
			priority: "normal",
			reason: "harassment",
			source: "member",
			status: "open",
			subjectProfileId: profileId,
		})
	);
const GOOGLE = { emails: ["river@x.com"], google: "g-1" };

describe("someone banned who deletes their account and signs up again", () => {
	it.each([
		["email", { emails: ["River@X.com"] }, { emails: [" river@x.com"] }],
		["Google account", GOOGLE, { emails: ["new@x.com"], google: "g-1" }],
		["Apple account", { apple: "a-1" }, { apple: "a-1", emails: ["r@x.com"] }],
	])(
		"with the same %s can use the app, and chat stays closed",
		async (_, before, after) => {
			const { root } = await goneWith(before);
			const back = await comesBack(2, root, after);
			expect(await statusOf(back)).toEqual(BANNED);
			expect(await back.t.query(api.users.getCurrent, {})).toMatchObject({
				accountStatus: "active",
			});
			await expect(
				back.t.mutation(api.chat.settings.setReadReceipts, { on: true })
			).rejects.toThrow("no longer available");
		}
	);

	it("has chat again a year after the ban, and not from when they came back", async () => {
		const { root } = await goneWith(GOOGLE);
		later(200 * DAY);
		const back = await comesBack(2, root, GOOGLE);
		vi.setSystemTime(NOW - 10 * DAY + YEAR - 1);
		expect(await statusOf(back)).toEqual(BANNED);
		later(1);
		expect(await statusOf(back)).toEqual(OPEN);
		await back.t.mutation(api.chat.settings.setReadReceipts, { on: true });
	});

	it("has their screens told when the year is over", async () => {
		const { root } = await goneWith(GOOGLE);
		await comesBack(2, root, GOOGLE);
		const jobs = await root.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect()
		);
		expect(
			jobs
				.filter(({ name }) => name.endsWith("restrictionOver:mark"))
				.map(({ scheduledTime }) => scheduledTime)
		).toEqual([NOW - 10 * DAY + YEAR]);
	});

	it("has one ban there, however often they sign in", async () => {
		const { root } = await goneWith(GOOGLE);
		const { t } = await comesBack(2, root, GOOGLE);
		later(HOUR);
		await t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await settle(root);
		expect(
			clerk.calls.filter((call) => call === "GET user_test_2")
		).toHaveLength(2);
		expect(await bansIn(root)).toHaveLength(2);
	});

	it("loses what their phone opens chat with, for good", async () => {
		const { root } = await goneWith(GOOGLE);
		vi.stubEnv("CONVEX_SITE_URL", "https://xolace-test.convex.site");
		const back = await comesBack(2, root, { emails: ["new@x.com"] });
		await root.run((ctx) =>
			ctx.db.insert("push_devices", {
				appVersion: "2.0.0",
				emotionalProfileId: back.profileId,
				expoPushToken: tokenOf("new"),
				lastRegisteredAt: Date.now(),
			})
		);
		const credential = await credentialOf(back, "new");
		const opens = async () => (await preview(root, credential, "any")).status;
		expect(await opens()).toBe(200);
		// They add the sign-in they were banned with.
		clerk.has(2, GOOGLE);
		later(HOUR);
		await back.t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await settle(root);
		expect(await statusOf(back)).toEqual(BANNED);
		expect(await opens()).toBe(401);
		vi.setSystemTime(NOW - 10 * DAY + YEAR);
		expect(await statusOf(back)).toEqual(OPEN);
		expect(await opens()).toBe(401);
	});

	it("is asked about when they reply from a notification, as when they write in the app", async () => {
		const { root } = await goneWith(GOOGLE);
		vi.stubEnv("CONVEX_SITE_URL", "https://xolace-test.convex.site");
		const back = await comesBack(2, root, { emails: ["new@x.com"] });
		const xolacer = await comesBack(3, root, { emails: ["x@x.com"] });
		await becomeXolacer(xolacer);
		const { conversationId } = await openChat({ seeker: back, xolacer });
		await root.run((ctx) =>
			ctx.db.insert("push_devices", {
				appVersion: "2.0.0",
				emotionalProfileId: back.profileId,
				expoPushToken: tokenOf("new"),
				lastRegisteredAt: Date.now(),
			})
		);
		const credential = await credentialOf(back, "new");
		clerk.has(2, GOOGLE);
		later(2 * HOUR);
		await post(root, "reply", credential, {
			clientId: "r1",
			conversationId,
			text: "Hi",
		});
		await settle(root);
		expect(await statusOf(back)).toEqual(BANNED);
	});

	it("adds nothing to a record whose year is over when they delete that one too", async () => {
		const { root } = await goneWith(GOOGLE);
		const back = await comesBack(2, root, { ...GOOGLE, apple: "a-2" });
		vi.setSystemTime(NOW - 10 * DAY + YEAR);
		await deleteAccount(back);
		expect(await isGone(back)).toBe(true);
		expect(await codesIn(root)).toHaveLength(2);
		expect(clerk.calls.slice(-1)).toEqual(["DELETE user_test_2"]);
	});

	it("gains nothing by doing it again, with another sign-in added on the way", async () => {
		const { banId, root } = await goneWith(GOOGLE);
		later(30 * DAY);
		const second = await comesBack(2, root, { ...GOOGLE, apple: "a-2" });
		await deleteAccount(second);
		expect(await isGone(second)).toBe(true);
		const ends = new Set((await codesIn(root)).map(({ endsAt }) => endsAt));
		expect(ends).toEqual(new Set([NOW - 10 * DAY + YEAR]));
		expect(await codesIn(root)).toHaveLength(3);
		expect((await bansIn(root)).map(({ _id }) => _id)).toEqual([banId]);

		// With only what they added.
		const third = await comesBack(3, root, { apple: "a-2" });
		expect(await statusOf(third)).toEqual(BANNED);
		expect(await listed(root)).toMatchObject([
			{ until: NOW - 10 * DAY + YEAR },
			{ until: NOW - 10 * DAY + YEAR },
		]);
	});

	it("is banned on both of two accounts", async () => {
		const { root } = await goneWith(GOOGLE);
		const one = await comesBack(2, root, { emails: GOOGLE.emails });
		const two = await comesBack(3, root, { google: GOOGLE.google });
		expect(await statusOf(one)).toEqual(BANNED);
		expect(await statusOf(two)).toEqual(BANNED);
	});

	it("keeps the ban, and the record, when they delete all their data", async () => {
		const { root } = await goneWith(GOOGLE);
		const back = await comesBack(2, root, GOOGLE);
		await root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: back.profileId,
		});
		await settle(root);
		expect(await statusOf(back)).toEqual(BANNED);
		expect(await codesIn(root)).toHaveLength(2);
	});
});

describe("nobody else", () => {
	it.each<[string, FakeSignIns, FakeSignIns]>([
		["with another address", GOOGLE, { emails: ["wren@x.com"], google: "g-2" }],
		["whose address differs by a dot", GOOGLE, { emails: ["ri.ver@x.com"] }],
		["whose address has a + in it", GOOGLE, { emails: ["river+a@x.com"] }],
		[
			"whose address someone banned had only typed in",
			{ google: "g-1", unverified: { emails: ["wren@x.com"], google: "g-2" } },
			{ emails: ["wren@x.com"], google: "g-2" },
		],
		[
			"who only typed in the address of someone banned",
			GOOGLE,
			{ emails: ["wren@x.com"], unverified: GOOGLE },
		],
		[
			"whose Apple number is that Google number",
			{ google: "1" },
			{ apple: "1" },
		],
	])("%s is kept out", async (_, before, after) => {
		const { root } = await goneWith(before);
		const other = await comesBack(2, root, after);
		expect(await statusOf(other)).toEqual(OPEN);
	});

	it.each<[string, (who: SeededUser) => Promise<unknown>]>([
		["was never banned", () => Promise.resolve()],
		[
			"was only restricted",
			({ profileId, root }) =>
				root.run((ctx) =>
					ctx.db.insert("moderation_restrictions", {
						by: "staff",
						createdAt: NOW,
						endsAt: NOW + DAY,
						kind: "restrict",
						profileId,
						until: NOW + DAY,
					})
				),
		],
		["was banned more than a year ago", (who) => banned(who, NOW - YEAR)],
		[
			"had their ban lifted",
			async (who) => lift(who.root, await banned(who, NOW - DAY)),
		],
	])("leaves a record who %s", async (_, stop) => {
		clerk.has(1, GOOGLE);
		const old = await signUp(1);
		await stop(old);
		await deleteAccount(old);
		expect(await isGone(old)).toBe(true);
		expect(await codesIn(old.root)).toEqual([]);
		expect(clerk.calls).toEqual(["DELETE user_test_1"]);
		const back = await comesBack(2, old.root, GOOGLE);
		expect(await statusOf(back)).toEqual(OPEN);
		// With nobody on record, Clerk isn't asked who anyone is.
		expect(clerk.calls).toHaveLength(1);
	});

	it("is kept out by a record past its year that is still there", async () => {
		const { root } = await goneWith(GOOGLE);
		vi.setSystemTime(NOW - 10 * DAY + YEAR);
		expect(await codesIn(root)).toHaveLength(2);
		expect(await statusOf(await comesBack(2, root, GOOGLE))).toEqual(OPEN);
		expect(await bansIn(root)).toHaveLength(1);
	});
});

describe("the record", () => {
	it("has codes and a date, and neither it nor a log says what they are of", async () => {
		const { banId, root } = await goneWith({ ...GOOGLE, apple: "a-77" });
		await comesBack(2, root, GOOGLE);
		const codes = await codesIn(root);
		expect(codes).toHaveLength(3);
		for (const { _creationTime, _id, ...row } of codes) {
			expect(row).toEqual({
				banId,
				code: expect.stringMatching(CODE),
				endsAt: NOW - 10 * DAY + YEAR,
			});
		}
		// Made with the key: the same address under another is another code.
		const [first] = codes;
		vi.stubEnv("CHAT_BAN_RECORD_KEY", `another ${KEY}`);
		const back = await comesBack(3, root, GOOGLE);
		expect(await statusOf(back)).toEqual(OPEN);
		expect(await codesIn(root)).toContainEqual(first);

		const said = JSON.stringify([
			logged,
			await allScheduledCalls(root),
			await bansIn(root),
			codes,
		]);
		for (const secret of ["river@x.com", "g-1", "a-77"]) {
			expect(said).not.toContain(secret);
		}
		for (const { code } of codes) {
			expect(
				JSON.stringify([logged, await allScheduledCalls(root)])
			).not.toContain(code);
		}
	});

	it("is made before the account goes from Clerk, and once", async () => {
		const { old, root } = await goneWith(GOOGLE);
		expect(clerk.calls).toEqual(["GET user_test_1", "DELETE user_test_1"]);
		expect(await codesIn(root)).toHaveLength(2);
		expect(await isGone(old)).toBe(true);
	});

	it("is written once, however often it is", async () => {
		clerk.has(1, GOOGLE);
		const { root, t, userId, ...rest } = await signUp(1);
		await banned({ root, t, userId, ...rest });
		await t.mutation(api.users.requestDeletion, {});
		const write = () =>
			root.mutation(internal.chat.moderation.banRecord.write, {
				codes: ["one", "two"],
				userId,
			});
		await write();
		await write();
		expect(await codesIn(root)).toHaveLength(2);
	});

	it("waits for Clerk, with the account, and is made when it answers", async () => {
		clerk.has(1, GOOGLE);
		const old = await signUp(1);
		await banned(old);
		clerk.state.isDown = true;
		await deleteAccount(old);
		await sweepDeletions(old.root);
		expect(await isGone(old)).toBe(false);
		clerk.state.isDown = false;
		await sweepDeletions(old.root);
		expect(await isGone(old)).toBe(true);
		expect(await codesIn(old.root)).toHaveLength(2);
	});

	it("is asked for once at a time", async () => {
		clerk.has(1, GOOGLE);
		const old = await signUp(1);
		await banned(old);
		await old.t.mutation(api.users.requestDeletion, {});
		const run = () =>
			old.root.mutation(internal.jobs.accountDeletion.purgeUser, {
				userId: old.userId,
			});
		await run();
		await run();
		await settle(old.root);
		expect(clerk.calls.filter((call) => call.startsWith("GET"))).toHaveLength(
			1
		);
	});

	it.each([
		[
			"Clerk never answers",
			() => {
				clerk.state.isDown = true;
			},
			5,
		],
		["there is no key", () => vi.stubEnv("CHAT_BAN_RECORD_KEY", ""), 1],
		[
			"Clerk has nobody by that id",
			() => {
				clerk.calls.length = 0;
				clerk.has(1, {});
				clerk.forgets(1);
			},
			1,
		],
	])(
		"doesn't stop the deletion where %s, and the log says whose is missing",
		async (_, breaks, runs) => {
			clerk.has(1, GOOGLE);
			const old = await signUp(1);
			await banned(old);
			breaks();
			await deleteAccount(old);
			for (let n = 1; n < runs; n += 1) {
				expect(await isGone(old)).toBe(false);
				await sweepDeletions(old.root);
			}
			if (runs > 1) {
				expect(await isGone(old)).toBe(false);
				await sweepDeletions(old.root);
			}
			expect(await isGone(old)).toBe(true);
			expect(await codesIn(old.root)).toEqual([]);
			expect(
				logged.filter(
					(line) => line.startsWith("[ban record]") && line.includes(old.userId)
				)
			).toHaveLength(1);
		}
	);

	/** Deletes the account of someone banned who signs in with this. Our id for them, and what is on record. */
	async function recordOf(signIns: FakeSignIns) {
		clerk.has(1, signIns);
		const old = await signUp(1);
		await banned(old);
		await deleteAccount(old);
		expect(await isGone(old)).toBe(true);
		return {
			codes: await codesIn(old.root),
			// There is no Stream here.
			said: logged.filter((line) => !line.startsWith("[xolacerChat]")),
			userId: old.userId,
		};
	}

	it.each<[string, FakeSignIns]>([
		["nothing", {}],
		["an address that is empty", { emails: ["  "] }],
		["only what they typed in", { unverified: GOOGLE }],
	])("says so when it comes out empty, as Clerk has %s", async (_, signIns) => {
		const { codes, said, userId } = await recordOf(signIns);
		expect(codes).toEqual([]);
		expect(said).toEqual([
			`[ban record] no way that ${userId} signs in is one we can tell them by`,
		]);
	});

	it("names a provider that it can't use, and not who they are there", async () => {
		const { codes, said } = await recordOf({
			emails: ["river@x.com"],
			other: { id: "n-1", provider: "oauth_new" },
		});
		expect(codes).toHaveLength(1);
		expect(said).toEqual([
			"[clerk] user sign-ins: can't use one from oauth_new",
		]);
	});

	it("isn't made with a key that could be guessed, and the log doesn't say it", async () => {
		const short = KEY.slice(0, 31);
		vi.stubEnv("CHAT_BAN_RECORD_KEY", short);
		const { codes, said, userId } = await recordOf(GOOGLE);
		expect(codes).toEqual([]);
		expect(said).toEqual([
			`[ban record] can't tell who ${userId} is: CHAT_BAN_RECORD_KEY has fewer than 32 characters`,
		]);
	});

	it("is of how they sign in now, where they had called a deletion off", async () => {
		clerk.has(1, { emails: ["old@x.com"] });
		const old = await signUp(1);
		await banned(old);
		await old.t.mutation(api.users.requestDeletion, {});
		await old.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: old.userId,
		});
		// Clerk answers once they are back.
		await old.t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await settle(old.root);
		expect(clerk.calls).toEqual([]);
		await old.root.mutation(internal.chat.moderation.banRecord.write, {
			codes: ["one that was on its way"],
			userId: old.userId,
		});
		expect(await codesIn(old.root)).toEqual([]);
		expect(await statusOf(old)).toEqual(BANNED);

		clerk.has(1, { google: "g-9" });
		later(1000);
		await deleteAccount(old);
		expect(await isGone(old)).toBe(true);
		const back = await comesBack(2, old.root, { google: "g-9" });
		expect(await statusOf(back)).toEqual(BANNED);
	});

	it("brings no second ban on the account it was made for, if that stays", async () => {
		clerk.has(1, GOOGLE);
		const old = await signUp(1);
		await banned(old);
		await old.t.mutation(api.users.requestDeletion, {});
		await old.root.mutation(internal.chat.moderation.banRecord.write, {
			codes: ["one"],
			userId: old.userId,
		});
		await old.t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await old.root.mutation(internal.chat.moderation.returning.settle, {
			codes: ["one"],
			userId: old.userId,
		});
		expect(await bansIn(old.root)).toHaveLength(1);
	});

	it("isn't made when staff lift the ban while Clerk is asked", async () => {
		clerk.has(1, GOOGLE);
		const old = await signUp(1);
		const banId = await banned(old);
		await old.t.mutation(api.users.requestDeletion, {});
		await old.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: old.userId,
		});
		await lift(old.root, banId);
		await settle(old.root);
		expect(await isGone(old)).toBe(true);
		expect(await codesIn(old.root)).toEqual([]);
	});

	it("is gone a year after the ban, and so is all that came of it", async () => {
		const { root } = await goneWith(GOOGLE);
		later(40 * DAY);
		await sweep(root);
		expect(await codesIn(root)).toHaveLength(2);
		expect(await bansIn(root)).toHaveLength(1);
		await comesBack(2, root, GOOGLE);
		vi.setSystemTime(NOW - 10 * DAY + YEAR);
		expect(await listed(root)).toEqual([]);
		await sweep(root);
		expect(await codesIn(root)).toEqual([]);
		later(DAY);
		await sweep(root);
		expect(await bansIn(root)).toEqual([]);
	});

	it("is made and looked at with chat switched off too, and changes nothing there", async () => {
		vi.stubEnv("CHAT_V1_LIVE", "false");
		const { root } = await goneWith(GOOGLE);
		expect(await codesIn(root)).toHaveLength(2);
		const back = await comesBack(2, root, GOOGLE);
		const calls = (await allScheduledCalls(root)).map(({ name }) => name);
		expect(calls.some((name) => name.endsWith("endForBan"))).toBe(false);
		vi.stubEnv("CHAT_V1_LIVE", "true");
		expect(await statusOf(back)).toEqual(BANNED);
	});
});

describe("lifting it", () => {
	it.each([
		["old", 0],
		["new", 1],
	])(
		"on the %s account opens chat on all of them, and takes the record",
		async (_, which) => {
			const { root } = await goneWith(GOOGLE);
			const back = await comesBack(2, root, GOOGLE);
			const bans = await bansIn(root);
			expect(bans).toHaveLength(2);
			expect(await lift(root, must(bans[which])._id)).toEqual({
				changed: true,
			});
			expect(await statusOf(back)).toEqual(OPEN);
			expect(await codesIn(root)).toEqual([]);
			expect(await listed(root)).toEqual([]);
			expect(await statusOf(await comesBack(3, root, GOOGLE))).toEqual(OPEN);
			for (const { _id } of bans) {
				expect(await lift(root, _id)).toEqual({ changed: false });
			}
			const log = await root.run((ctx) =>
				ctx.db.query("admin_audit_log").collect()
			);
			expect(log.map(({ action }) => action)).toEqual(["chat_ban_lifted"]);
		}
	);

	/** Banned on two accounts with nothing in common, and back on one that has the sign-ins of both. */
	async function goneTwice() {
		clerk.has(1, GOOGLE);
		const one = await signUp(1);
		const { root } = one;
		const other = await comesBack(2, root, { apple: "a-2" });
		const reports: Id<"moderation_reports">[] = [];
		for (const who of [one, other]) {
			const reportId = await reportOf(who);
			reports.push(reportId);
			await banned(who, NOW, reportId);
			await deleteAccount(who);
		}
		const back = await comesBack(3, root, { ...GOOGLE, apple: "a-2" });
		return { back, reports, root };
	}
	const actsOf = (root: Root) =>
		root.run((ctx) => ctx.db.query("admin_audit_log").collect());

	it.each([0, 1, 2, 3])(
		"opens chat for someone who had two, whichever is lifted (%i)",
		async (which) => {
			const { back, reports, root } = await goneTwice();
			const bans = await bansIn(root);
			expect(bans).toHaveLength(4);
			await lift(root, must(bans[which])._id);
			expect(await statusOf(back)).toEqual(OPEN);
			expect(await listed(root)).toEqual([]);
			expect(await codesIn(root)).toEqual([]);
			const acts = await actsOf(root);
			expect(acts).toHaveLength(2);
			expect(acts).toEqual(
				expect.arrayContaining(
					reports.map((reportId) =>
						expect.objectContaining({
							action: "chat_ban_lifted",
							adminClerkUserId: makeIdentity(90).subject,
							reportId,
						})
					)
				)
			);
		}
	);

	it("opens it too once the account that had both is gone", async () => {
		const { back, root } = await goneTwice();
		await deleteAccount(back);
		const [first] = await bansIn(root);
		await lift(root, must(first)._id);
		expect(await listed(root)).toEqual([]);
		const again = await comesBack(4, root, { ...GOOGLE, apple: "a-2" });
		expect(await statusOf(again)).toEqual(OPEN);
	});

	it("leaves the ban of anybody else", async () => {
		const { banId, root } = await goneWith(GOOGLE);
		const other = await comesBack(2, root, { apple: "a-2" });
		await banned(other);
		await lift(root, banId);
		expect(await statusOf(other)).toEqual(BANNED);
	});

	it("shows staff both, each with its end, and nothing of how they sign in", async () => {
		const { root } = await goneWith(GOOGLE);
		await comesBack(2, root, GOOGLE);
		const until = NOW - 10 * DAY + YEAR;
		const page = await listed(root);
		expect(page).toHaveLength(2);
		expect(page).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					isOnRecord: true,
					isReturn: false,
					kind: "ban",
					until,
				}),
				expect.objectContaining({
					byClerkUserId: "user_staff",
					isReturn: true,
					kind: "ban",
					until,
				}),
			])
		);
		const said = JSON.stringify(page);
		for (const { code } of await codesIn(root)) {
			expect(said).not.toContain(code);
		}
	});
});

describe("a ban of its own on an account that a ban came back to", () => {
	const actsOn = async (root: Root, reportId: Id<"moderation_reports">) =>
		must(await staff(root).query(api.admin.chatReports.get, { reportId })).acts;
	const decide = (
		root: Root,
		reportId: Id<"moderation_reports">,
		action: "ban" | "restrict" | "warn"
	) =>
		staff(root).mutation(api.admin.chatReports.decide, {
			action,
			reportId,
			...(action === "restrict" && { length: "day" as const }),
		});

	/** Back for 100 days when staff ban them for what they did there. */
	async function bannedAnew() {
		const { root } = await goneWith(GOOGLE);
		const back = await comesBack(2, root, GOOGLE);
		later(100 * DAY);
		const reportId = await reportOf(back);
		expect(await actsOn(root, reportId)).toMatchObject({
			canBanAnew: true,
			person: "banned",
		});
		for (const action of ["warn", "restrict"] as const) {
			await expectCode(() => decide(root, reportId, action), "not_offered");
		}
		expect(await decide(root, reportId, "ban")).toMatchObject({
			action: "ban",
			changed: true,
		});
		const own = must((await bansIn(root)).at(-1));
		expect(own.profileId).toBe(back.profileId);
		return { at: own.createdAt, back, root };
	}

	it("can be given, once, and outlasts the first", async () => {
		const { back, root } = await bannedAnew();
		const next = await reportOf(back);
		expect(await actsOn(root, next)).toMatchObject({
			canBanAnew: false,
			person: "banned",
		});
		await expectCode(() => decide(root, next, "ban"), "not_offered");
		vi.setSystemTime(NOW - 10 * DAY + YEAR);
		await sweep(root);
		expect(await statusOf(back)).toEqual(BANNED);
	});

	it("is on record with its own end when they delete that account too", async () => {
		const { at, back, root } = await bannedAnew();
		await deleteAccount(back);
		expect(await isGone(back)).toBe(true);
		const third = await comesBack(3, root, GOOGLE);
		vi.setSystemTime(NOW - 10 * DAY + YEAR);
		await sweep(root);
		expect(await statusOf(third)).toEqual(BANNED);
		vi.setSystemTime(at + YEAR - 1);
		expect(await statusOf(third)).toEqual(BANNED);
		later(1);
		expect(await statusOf(third)).toEqual(OPEN);
	});

	it("is what staff see for good, and lifting it lifts both", async () => {
		const { back, root } = await bannedAnew();
		const [first] = await listed(root);
		expect(first).toMatchObject({ isOnRecord: true, isReturn: false });
		expect(first).not.toHaveProperty("until");
		await lift(root, must(first)._id);
		expect(await statusOf(back)).toEqual(OPEN);
		expect(await codesIn(root)).toEqual([]);
	});

	it("holds what they said for 30 days from its own day", async () => {
		const { at, back, root } = await bannedAnew();
		// Without the report it was given on, which would hold it as long.
		const until = await root.run(async (ctx) => {
			for (const { _id } of await ctx.db
				.query("moderation_reports")
				.collect()) {
				await ctx.db.delete("moderation_reports", _id);
			}
			return await heldFor(ctx, back.profileId, Date.now());
		});
		expect(until).toBe(at + 30 * DAY);
	});
});

describe("a sign-in that is added later", () => {
	/** With a chat open, on an account that isn't of someone banned yet. */
	async function chatting() {
		const { root } = await goneWith(GOOGLE);
		const seeker = await comesBack(2, root, { emails: ["wren@x.com"] });
		const xolacer = await comesBack(3, root, { emails: ["ash@x.com"] });
		await becomeXolacer(xolacer);
		const chat = await openChat({ seeker, xolacer });
		await settle(root);
		clerk.has(2, { emails: ["wren@x.com"], google: GOOGLE.google });
		return chat;
	}
	const use = ({ t }: SeededUser) =>
		t.mutation(api.chat.settings.setReadReceipts, { on: true });

	it("closes chat within an hour of its use, and ends what they had, as any ban", async () => {
		const { conversationId, root, seeker, xolacer } = await chatting();
		later(HOUR / 2);
		await use(seeker);
		await settle(root);
		expect(await statusOf(seeker)).toEqual(OPEN);
		later(HOUR);
		await use(seeker);
		await settle(root);
		expect(await statusOf(seeker)).toEqual(BANNED);
		expect(
			(await xolacer.t.query(api.chat.reads.thread, { conversationId }))?.status
		).toBe("closed");
		expect(await statusOf(xolacer)).toEqual(OPEN);
	});

	it("closes it at the next sign-in", async () => {
		const { root, seeker } = await chatting();
		later(2 * MINUTE);
		await seeker.t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await settle(root);
		expect(await statusOf(seeker)).toEqual(BANNED);
	});

	it("leaves chat as it is while Clerk doesn't answer", async () => {
		const { root, seeker } = await chatting();
		clerk.state.isDown = true;
		later(2 * HOUR);
		await use(seeker);
		await settle(root);
		expect(await statusOf(seeker)).toEqual(OPEN);
		await use(seeker);
	});

	it("has the daily check end what was left open", async () => {
		const { conversationId, root, seeker } = await chatting();
		vi.stubEnv("CHAT_V1_LIVE", "false");
		later(2 * HOUR);
		await seeker.t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await settle(root);
		vi.stubEnv("CHAT_V1_LIVE", "true");
		const statusIn = () =>
			root.run(
				async (ctx) =>
					(await ctx.db.get("chat_conversations", conversationId))?.status
			);
		expect(await statusIn()).toBe("open");
		await sweep(root);
		expect(await statusIn()).toBe("closed");
	});
});

describe("a new account that Clerk can't speak for yet", () => {
	async function unknown(signIns: FakeSignIns) {
		const { root } = await goneWith(GOOGLE);
		clerk.state.isDown = true;
		return await comesBack(2, root, signIns);
	}

	const askedOf = async ({ profileId, root }: SeededUser) =>
		must(
			await root.run((ctx) =>
				ctx.db
					.query("moderation_sign_in_checks")
					.withIndex("by_profile", (q) => q.eq("profileId", profileId))
					.unique()
			)
		);

	it("has the app, and no chat until it does", async () => {
		const who = await unknown({ emails: ["wren@x.com"] });
		expect(await statusOf(who)).toEqual({ live: false });
		await expectCode(() => who.t.query(api.chat.reads.inbox, {}), "not_live");
		await expectCode(
			() => who.t.mutation(api.chat.settings.setReadReceipts, { on: true }),
			"not_live"
		);
		expect(await who.t.query(api.users.getCurrent, {})).toMatchObject({
			accountStatus: "active",
		});
		clerk.state.isDown = false;
		await vi.advanceTimersByTimeAsync(3 * MINUTE);
		await settle(who.root);
		expect(await statusOf(who)).toEqual(OPEN);
	});

	it("has no chat either where Clerk doesn't know them yet", async () => {
		const { root } = await goneWith(GOOGLE);
		expect(await statusOf(await signUp(2, root))).toEqual({ live: false });
	});

	it("gets no ban while it is being deleted", async () => {
		const who = await unknown(GOOGLE);
		const [code] = await codesIn(who.root);
		await who.t.mutation(api.users.requestDeletion, {});
		await who.root.mutation(internal.chat.moderation.returning.settle, {
			codes: [must(code).code],
			userId: who.userId,
		});
		expect(await bansIn(who.root)).toHaveLength(1);
	});

	it("is banned once it says that they were", async () => {
		const who = await unknown(GOOGLE);
		expect(await statusOf(who)).toEqual({ live: false });
		clerk.state.isDown = false;
		await vi.advanceTimersByTimeAsync(3 * MINUTE);
		await settle(who.root);
		expect(await statusOf(who)).toEqual(BANNED);
	});

	it("has chat after a day all the same, and the log says so", async () => {
		const who = await unknown({ emails: ["wren@x.com"] });
		await vi.advanceTimersByTimeAsync(DAY - MINUTE);
		expect(await statusOf(who)).toEqual({ live: false });
		// To the minute, and with a write: it is what an open screen hears of.
		await vi.advanceTimersByTimeAsync(2 * MINUTE);
		expect(await statusOf(who)).toEqual(OPEN);
		expect(logged.at(-1)).toBe(
			`[ban record] ${who.userId} has chat, though unchecked`
		);
		expect(await askedOf(who)).not.toHaveProperty("waitsUntil");
	});

	it("is asked about again where the first time was lost half way", async () => {
		const { root } = await goneWith(GOOGLE);
		const lost = vi
			.spyOn(crypto.subtle, "sign")
			.mockRejectedValue(new Error("gone"));
		const who = await comesBack(2, root, { emails: ["wren@x.com"] });
		expect(await statusOf(who)).toEqual({ live: false });
		lost.mockRestore();
		await vi.advanceTimersByTimeAsync(3 * MINUTE);
		await settle(root);
		expect(await statusOf(who)).toEqual(OPEN);
	});

	it("has chat at once where there is no key to tell with", async () => {
		const { root } = await goneWith(GOOGLE);
		vi.stubEnv("CHAT_BAN_RECORD_KEY", "");
		expect(await statusOf(await comesBack(2, root, GOOGLE))).toEqual(OPEN);
		expect(logged.at(-1)).toContain("CHAT_BAN_RECORD_KEY is not set");
	});

	it("leaves nothing of the asking when it is deleted", async () => {
		const who = await unknown({ emails: ["wren@x.com"] });
		await deleteAccount(who);
		expect(await isGone(who)).toBe(true);
		expect(
			await who.root.run((ctx) =>
				ctx.db.query("moderation_sign_in_checks").collect()
			)
		).toEqual([]);
	});
});
