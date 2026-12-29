// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expectCode, openChat } from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	asUnauthed,
	asUser,
	makeIdentity,
} from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());

type Root = ReturnType<typeof asUnauthed>;
type Draft = Partial<(typeof api.admin.announcements.publish)["_args"]>;

const ADMIN = 9;
const NOW = Date.UTC(2026, 11, 28, 12);
/** One character as a person counts them, 11 as JavaScript does. */
const FAMILY = "👨‍👩‍👧‍👦";

let keys = 0;
/** Staff publish a draft that is fine but for what is given here. */
function publish(root: Root, draft: Draft = {}) {
	keys += 1;
	return asAdmin(ADMIN, root).mutation(api.admin.announcements.publish, {
		clientId: `key-${keys}`,
		text: "The tent opens at six.",
		...draft,
	});
}

const list = async (root: Root, numItems = 50) =>
	(
		await asAdmin(ADMIN, root).query(api.admin.announcements.list, {
			paginationOpts: { cursor: null, numItems },
		})
	).page;

/** One link on this text, and nothing else in it. */
const linked = (url: string, text = "Read more"): Draft => ({
	facets: [{ end: text.length, start: 0, url }],
	text,
});

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("publishing an announcement", () => {
	it("is for staff only, and so is their list", async () => {
		const root = asUnauthed();
		const draft = { clientId: "c", text: "Hi" };
		const opts = { paginationOpts: { cursor: null, numItems: 1 } };
		const { announcements } = api.admin;
		const { itemId } = await publish(root);
		const change = { expectedVersion: NOW, itemId, text: "Hi" };
		for (const [who, code] of [
			[root, "not_authenticated"],
			[asUser(1, root), "forbidden"],
		] as const) {
			await expectCode(() => who.query(announcements.get, { itemId }), code);
			await expectCode(() => who.mutation(announcements.edit, change), code);
			await expectCode(
				() => who.mutation(announcements.remove, { itemId }),
				code
			);
			await expectCode(() => who.mutation(announcements.publish, draft), code);
			await expectCode(() => who.query(announcements.list, opts), code);
		}
		expect((await list(root)).map(({ text }) => text)).toEqual([
			"The tent opens at six.",
		]);
	});

	it("lists the newest first, with who wrote it", async () => {
		const root = asUnauthed();
		await publish(root, { text: "One" });
		vi.setSystemTime(NOW + 1000);
		await publish(root, { text: "Two", title: "Second" });
		const { subject } = makeIdentity(ADMIN);
		expect(await list(root)).toEqual([
			{
				by: subject,
				itemId: expect.any(String),
				links: [],
				publishedAt: NOW + 1000,
				reactions: [],
				text: "Two",
				title: "Second",
				version: NOW + 1000,
			},
			{
				by: subject,
				itemId: expect.any(String),
				links: [],
				publishedAt: NOW,
				reactions: [],
				text: "One",
				version: NOW,
			},
		]);
	});

	it("never tells a camper who wrote it", async () => {
		const { root, t } = await asNewUser(1);
		await publish(root, { title: "Hello" });
		const [row] = await t.query(api.chat.reads.inbox, {});
		const conversationId = row?.conversationId as string;
		const told = [
			row,
			await t.query(api.chat.reads.thread, { conversationId }),
			await t.query(api.chat.reads.items, {
				conversationId: conversationId as never,
				paginationOpts: { cursor: null, numItems: 10 },
			}),
		];
		expect(JSON.stringify(told)).not.toContain(makeIdentity(ADMIN).subject);
	});

	it("publishes once, however often it is sent under one key", async () => {
		const root = asUnauthed();
		const draft = { ...linked("https://xolace.app"), clientId: "c1" };
		const [first, second] = await Promise.all([
			publish(root, draft),
			publish(root, draft),
		]);
		expect(second).toEqual(first);
		expect(await list(root)).toHaveLength(1);
		for (const other of [
			{ text: "Read mare" },
			{ title: "Now with one" },
			linked("https://xolace.org"),
		]) {
			await expectCode(
				() => publish(root, { ...draft, ...other }),
				"IDEMPOTENCY_CONFLICT"
			);
		}
	});

	it("makes one conversation, even with two first ones at the same moment", async () => {
		const { root, t } = await asNewUser(1);
		await Promise.all([
			publish(root, { text: "One" }),
			publish(root, { text: "Two" }),
		]);
		const rows = await t.query(api.chat.reads.inbox, {});
		expect(rows).toHaveLength(1);
		expect(rows[0]?.unread).toBe(2);
		expect(await list(root)).toHaveLength(2);
	});

	it("keeps a line in the audit log each time, without a word of it", async () => {
		const root = asUnauthed();
		const { itemId } = await publish(root, {
			clientId: "c1",
			title: "Tonight",
		});
		await publish(root, { clientId: "c1", title: "Tonight" });
		const log = await root.run((ctx) =>
			ctx.db.query("admin_audit_log").collect()
		);
		expect(log).toEqual([
			{
				_creationTime: expect.any(Number),
				_id: expect.any(String),
				action: "announcement_published",
				adminClerkUserId: makeIdentity(ADMIN).subject,
				announcementId: itemId,
				at: NOW,
			},
		]);
	});
});

describe("what an announcement may say", () => {
	it("is up to 4,000 characters and a title of 80, as a person counts them", async () => {
		const root = asUnauthed();
		await publish(root, {
			text: FAMILY.repeat(4000),
			title: FAMILY.repeat(80),
		});
		const [kept] = await list(root);
		expect(kept?.text).toBe(FAMILY.repeat(4000));
		expect(kept?.title).toBe(FAMILY.repeat(80));
	});

	it.each<[string, Draft, string]>([
		["a text of 4,001", { text: "a".repeat(4001) }, "too_long"],
		["a title of 81", { title: "a".repeat(81) }, "title_too_long"],
		["no text", { text: "" }, "empty"],
		["a text that shows nothing", { text: " \n\u200B" }, "empty"],
		["a title that shows nothing", { title: " \u200B" }, "empty"],
	])("refuses %s, and cuts nothing", async (_, draft, code) => {
		const root = asUnauthed();
		await expectCode(() => publish(root, draft), code);
		expect(await list(root)).toEqual([]);
	});
});

describe("the links in an announcement", () => {
	it.each([
		"https://xolace.app",
		"https://www.xolaceinc.com/lantern/sleep?from=share#top",
		"https://Example.org:8443/a/b_(c)%20d?x=1&y=@me",
		"mailto:help@xolaceinc.com",
		"mailto:help+camp@xolaceinc.com?subject=Hello%20there",
		"xolace://letters",
		"xolace://settings/notifications",
		"xolace://library/box-breathing",
	])("may be %s", async (url) => {
		const root = asUnauthed();
		await publish(root, linked(url));
		expect((await list(root))[0]?.links).toEqual([{ end: 9, start: 0, url }]);
	});

	it.each([
		["a script", "javascript:alert(1)"],
		[
			"a script made to look like a site",
			"javascript://xolace.app/%0aalert(1)",
		],
		["data", "data:text/html,<b>hi</b>"],
		["a file", "file:///etc/passwd"],
		["a phone number", "tel:911"],
		["a site without encryption", "http://xolace.app"],
		["a scheme in capitals", "HTTPS://xolace.app"],
		["a script in capitals", "JavaScript:alert(1)"],
		["no scheme", "xolace.app"],
		["one that takes the page's scheme", "//xolace.app"],
		["a space before", " https://xolace.app"],
		["a space after", "https://xolace.app "],
		["a space inside", "https://xolace.app/a b"],
		["a line break after", "https://xolace.app\n"],
		["a tab in the scheme", "java\tscript:alert(1)"],
		["a control character before", "\u0001https://xolace.app"],
		["an invisible character", "https://xolace.app/\u200Ba"],
		["one that turns the text around", "https://xolace.app/\u202Egpj.exe"],
		["a backslash", "https://xolace.app\\@evil.com"],
		["a username", "https://xolace.app@evil.com"],
		["a username and password", "https://user:pass@xolace.app"],
		["a look-alike letter in the site", "https://xоlace.app"],
		["no site", "https://"],
		["a site with no dot", "https://localhost/a"],
		["a bare number for a site", "https://127.0.0.1"],
		["an email to nobody", "mailto:"],
		["an email without a site", "mailto:help"],
		["an email to two people", "mailto:a@xolace.app,b@xolace.app"],
		["a look-alike of the app's scheme", "xo1ace://letters"],
		["one that only starts like the app's", "xolace-dev://letters"],
		["the app's scheme in capitals", "XOLACE://letters"],
		["the app's scheme without slashes", "xolace:letters"],
		["a screen the app keeps to itself", "xolace://e2e-sign-in"],
		["a screen that deletes an account", "xolace://settings/delete"],
		["someone's chat", "xolace://chat/k17abc"],
		["a way around the list", "xolace://letters/../e2e-sign-in"],
		["a screen with something added", "xolace://letters?next=https://evil.com"],
		["a word every object has", "xolace://constructor"],
		["a library entry with no name", "xolace://library/"],
		["one that is far too long", `https://xolace.app/${"a".repeat(2000)}`],
	])("may not be %s", async (_, url) => {
		const root = asUnauthed();
		await expectCode(() => publish(root, linked(url)), "link_refused");
		expect(await list(root)).toEqual([]);
	});

	it("can be several, in the order they stand", async () => {
		const root = asUnauthed();
		const at = (start: number, end: number) => ({
			end,
			start,
			url: "https://xolace.app",
		});
		await publish(root, { facets: [at(4, 7), at(0, 3)], text: "one two" });
		expect((await list(root))[0]?.links).toEqual([at(0, 3), at(4, 7)]);
	});

	it.each<[string, string, [number, number][]]>([
		[
			"overlap",
			"one two",
			[
				[0, 4],
				[3, 7],
			],
		],
		[
			"are the same twice",
			"one two",
			[
				[0, 3],
				[0, 3],
			],
		],
		["run past the end", "one two", [[4, 8]]],
		["start before the text", "one two", [[-1, 3]]],
		["end before they start", "one two", [[3, 1]]],
		["hold nothing", "one two", [[3, 3]]],
		["hold only a space", "one two", [[3, 4]]],
		["split an emoji", `hi ${FAMILY}`, [[0, 5]]],
		["start inside an emoji", `${FAMILY} hi`, [[2, 14]]],
		["aren't at whole places", "one two", [[0, 2.5]]],
		["aren't at a number", "one two", [[Number.NaN, 3]]],
	])("are refused when they %s", async (_, text, places) => {
		const root = asUnauthed();
		const facets = places.map(([start, end]) => ({
			end,
			start,
			url: "https://xolace.app",
		}));
		await expectCode(() => publish(root, { facets, text }), "link_refused");
	});

	it("are 20 at most", async () => {
		const root = asUnauthed();
		const facets = Array.from({ length: 21 }, (_, i) => ({
			end: 2 * i + 1,
			start: 2 * i,
			url: "https://xolace.app",
		}));
		const text = "a ".repeat(21);
		await publish(root, { facets: facets.slice(1), text });
		await expectCode(() => publish(root, { facets, text }), "link_refused");
	});
});

const get = (root: Root, itemId: string) =>
	asAdmin(ADMIN, root).query(api.admin.announcements.get, { itemId });

type Edit = (typeof api.admin.announcements.edit)["_args"];

/** Staff save an edit over the words that are there now, unless given others. */
async function edit(
	root: Root,
	itemId: Id<"chat_items">,
	change: Partial<Edit>,
	staff = ADMIN
) {
	const now = await get(root, itemId);
	await asAdmin(staff, root).mutation(api.admin.announcements.edit, {
		expectedVersion: now?.version ?? 0,
		itemId,
		text: "The tent opens at six.",
		...change,
	});
}
const remove = (root: Root, itemId: Id<"chat_items">) =>
	asAdmin(ADMIN, root).mutation(api.admin.announcements.remove, { itemId });

const actsIn = async (root: Root) =>
	(await root.run((ctx) => ctx.db.query("admin_audit_log").collect())).map(
		({ action, adminClerkUserId, announcementId }) => ({
			action,
			adminClerkUserId,
			announcementId,
		})
	);
const heldIn = (root: Root) =>
	root.run((ctx) => ctx.db.query("chat_removed_text").collect());

describe("editing an announcement", () => {
	it("keeps what it said before for staff, with who wrote it and when", async () => {
		const root = asUnauthed();
		const { itemId } = await publish(root, {
			...linked("https://xolace.app"),
			title: "Tonight",
		});
		vi.setSystemTime(NOW + 1000);
		await edit(root, itemId, { text: "Two" }, 8);
		vi.setSystemTime(NOW + 2000);
		await edit(root, itemId, { text: "Three" });
		const [ash, fern] = [ADMIN, 8].map((n) => makeIdentity(n).subject);
		expect(await get(root, itemId)).toEqual({
			by: ash,
			earlier: [
				{
					at: NOW + 1000,
					by: fern,
					links: [],
					replacedAt: NOW + 2000,
					text: "Two",
				},
				{
					at: NOW,
					by: ash,
					links: [{ end: 9, start: 0, url: "https://xolace.app" }],
					replacedAt: NOW + 1000,
					text: "Read more",
					title: "Tonight",
				},
			],
			edited: { at: NOW + 2000, by: ash },
			itemId,
			links: [],
			publishedAt: NOW,
			reactions: [],
			text: "Three",
			version: NOW + 2000,
		});
		expect((await list(root))[0]).toMatchObject({
			by: ash,
			edited: { at: NOW + 2000, by: ash },
			text: "Three",
		});
		vi.setSystemTime(NOW + 31 * 24 * 60 * 60_000);
		expect((await get(root, itemId))?.earlier).toEqual([]);
		// The page says what time it is only to have it asked again: it can't bring them back.
		const asked = await asAdmin(ADMIN, root).query(
			api.admin.announcements.get,
			{ itemId, now: NOW }
		);
		expect(asked?.earlier).toEqual([]);
	});

	it("keeps the last 50 versions", async () => {
		const root = asUnauthed();
		const { itemId } = await publish(root, { text: "Version 0" });
		for (let n = 1; n <= 52; n++) {
			await edit(root, itemId, { text: `Version ${n}` });
		}
		const earlier = (await get(root, itemId))?.earlier ?? [];
		expect(earlier).toHaveLength(50);
		expect(earlier[0]?.text).toBe("Version 51");
		expect(earlier.at(-1)?.text).toBe("Version 2");
		expect(await heldIn(root)).toHaveLength(50);
	});

	it("doesn't write over what someone else saved meanwhile, in the same moment too", async () => {
		const root = asUnauthed();
		const { itemId } = await publish(root);
		const version = (await get(root, itemId))?.version;
		await edit(root, itemId, { text: "Theirs" }, 8);
		await expectCode(
			() => edit(root, itemId, { expectedVersion: version, text: "Mine" }),
			"announcement_changed"
		);
		expect((await get(root, itemId))?.text).toBe("Theirs");
		await edit(root, itemId, { text: "Mine" });
		expect((await get(root, itemId))?.text).toBe("Mine");
	});

	it("changes nothing when it says the same, so one sent twice is made once", async () => {
		const root = asUnauthed();
		const { itemId } = await publish(root, linked("https://xolace.app"));
		const before = await get(root, itemId);
		await edit(root, itemId, linked("https://xolace.app"));
		expect(await get(root, itemId)).toEqual(before);

		const change = {
			expectedVersion: before?.version,
			...linked("https://xolace.org"),
		};
		await edit(root, itemId, change);
		const after = await get(root, itemId);
		await edit(root, itemId, change);
		expect(await get(root, itemId)).toEqual(after);
		expect((await actsIn(root)).map(({ action }) => action)).toEqual([
			"announcement_published",
			"announcement_edited",
		]);
	});

	it.each<[string, Partial<Edit>, string]>([
		["a text of 4,001", { text: "a".repeat(4001) }, "too_long"],
		["a title of 81", { title: "a".repeat(81) }, "title_too_long"],
		["no text", { text: " " }, "empty"],
		["a script for a link", linked("javascript:alert(1)"), "link_refused"],
	])("refuses %s, as publishing does", async (_, change, code) => {
		const root = asUnauthed();
		const { itemId } = await publish(root);
		await expectCode(() => edit(root, itemId, change), code);
		expect((await get(root, itemId))?.edited).toBeUndefined();
	});
});

describe("deleting an announcement", () => {
	it("holds its words 30 days for staff, and takes them from everywhere else", async () => {
		const root = asUnauthed();
		const { itemId } = await publish(root, { text: "One", title: "Tonight" });
		await publish(root, { text: "Two" });
		await edit(root, itemId, { text: "One again", title: "Tonight" });
		vi.setSystemTime(NOW + 5000);
		await remove(root, itemId);
		expect((await list(root)).map(({ text }) => text)).toEqual(["Two"]);
		expect(await get(root, itemId)).toBeNull();
		const item = await root.run((ctx) => ctx.db.get("chat_items", itemId));
		expect(item).toMatchObject({ deletedAt: NOW + 5000, parts: [] });
		expect(item?.title).toBeUndefined();
		expect((await heldIn(root)).at(-1)).toMatchObject({
			parts: [{ text: "One again" }],
			purgeAfter: NOW + 5000 + 30 * 24 * 60 * 60_000,
			reason: "deleted",
			staff: { at: NOW + 1, clerkUserId: makeIdentity(ADMIN).subject },
			title: "Tonight",
		});
	});

	it("happens once, however often it is asked, and can't be edited back", async () => {
		const root = asUnauthed();
		const { itemId } = await publish(root);
		await Promise.all([remove(root, itemId), remove(root, itemId)]);
		await remove(root, itemId);
		await expectCode(
			() => edit(root, itemId, { text: "Back" }),
			"announcement_deleted"
		);
		expect(await heldIn(root)).toHaveLength(1);
		const by = { adminClerkUserId: makeIdentity(ADMIN).subject };
		expect(await actsIn(root)).toEqual([
			{ ...by, action: "announcement_published", announcementId: itemId },
			{ ...by, action: "announcement_deleted", announcementId: itemId },
		]);
	});

	it("and editing are for announcements only, never someone's message", async () => {
		const { conversationId, root, seeker } = await openChat();
		await publish(root);
		const { itemId } = await seeker.t.mutation(api.chat.messages.send, {
			clientId: "m1",
			conversationId,
			text: "Hi",
		});
		const code = "announcement_not_found";
		await expectCode(() => remove(root, itemId), code);
		await expectCode(() => edit(root, itemId, {}), code);
		expect(await get(root, itemId)).toBeNull();
		expect(await get(root, "not-an-id")).toBeNull();
	});
});
