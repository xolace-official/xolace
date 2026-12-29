/** What Xolace tells everyone: its row in Connect, its thread, its links, and this phone's copy. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { LegendListRef } from "@legendapp/list/react-native";
import { ANNOUNCEMENT_SCREENS } from "@xolace/backend/shared";
import { act } from "react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { canIn } from "./chat-model";
import {
	ANNOUNCEMENTS,
	announcement,
	NOW,
	XOLACE_THREAD,
} from "./dev/fixtures";
import {
	type App,
	type Chat,
	chat,
	launch,
	ME,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
	textsIn,
} from "./dev/phone";
import type { ServerItem } from "./item-text";
import { type Counts, shortCount, spokenCounts } from "./thread/counts";
import { offersOf } from "./thread/menu/offers";
import type { MessageRow } from "./thread/timeline/rows";

vi.mock("react-native-reanimated", () => ({
	useSharedValue: (value: unknown) => ({ get: () => value }),
}));

const ID = XOLACE_THREAD.conversationId;
type Screen = Awaited<ReturnType<App["open"]>>;

const announced = (...items: ServerItem[]) => {
	server.chats[ID] = { items, thread: XOLACE_THREAD };
};
const FIRST = announcement(1, "Quiet hours are back tonight.");
const TITLED = announcement(2, "Write one tonight.", {
	title: "Letters are here",
});

const listOf = async (app: App) => {
	const state = await app.connect();
	if (state.phase !== "ready") {
		throw new Error(state.phase);
	}
	return state;
};
const threadOf = (screen: Screen) => {
	const { state } = screen.result();
	if (state.phase !== "ready") {
		throw new Error(state.phase);
	}
	return state;
};
const cardsIn = (screen: Screen) =>
	threadOf(screen).rows.filter((row) => row.kind === "message");
const offered = (screen: Screen, row: MessageRow | undefined) =>
	row && offersOf(row, canIn(threadOf(screen)), NOW.getTime());
const shows = async (screen: Screen, ...items: ServerItem[]) => {
	announced(...items);
	screen.rerender(null);
	await settle();
};
const covers = async (screen: Screen, covered: boolean) => {
	phone.covered = covered;
	screen.rerender(null);
	await settle();
};

beforeEach(() => {
	server.chats.river = chat("river", "River", "Hi");
	announced(TITLED, FIRST);
});

describe("its row", () => {
	it("stands apart from the chats, with the last title and text", async () => {
		server.unread = { [ID]: 2 };
		const { rows, xolace } = await listOf(await launch(ME));
		expect(rows.map(({ name }) => name)).toEqual(["Ash", "River"]);
		expect(xolace).toMatchObject({
			id: ID,
			text: "Write one tonight.",
			title: "Letters are here",
			unread: { count: "2" },
		});
	});

	it("isn't there before anything is announced", async () => {
		server.chats = { river: chat("river", "River", "Hi") };
		expect((await listOf(await launch(ME))).xolace).toBeUndefined();
	});

	it("marks them read as a chat's does, and shows it offline at once", async () => {
		server.unread = { [ID]: 2 };
		const app = await launch(ME);
		const screen = await app.inConnect();
		server.online = false;
		screen.rerender(null);
		const { actions, state } = screen.result();
		const row = state.phase === "ready" && state.xolace;
		if (!row) {
			throw new Error("no row");
		}
		actions.act(row, "read");
		await settle();
		screen.rerender(null);
		const now = screen.result().state;
		expect(now.phase === "ready" && now.xolace?.unread).toBeUndefined();
		await app.comesBack(screen);
		expect(phone.markRead.mock.calls.map(([args]) => args)).toEqual([
			{
				clerkUserId: ME,
				conversationId: ID,
				queued: true,
				throughItemId: TITLED.itemId,
			},
		]);
	});
});

describe("its thread", () => {
	it("is Xolace's, read-only, with nothing to do to it", async () => {
		const screen = await (await launch(ME)).open(ID);
		const state = threadOf(screen);
		expect(state).toMatchObject({
			closed: {
				locked: true,
				text: "Only Xolace can write here. Drop a reaction instead.",
			},
			name: "Xolace",
			official: true,
		});
		expect(screen.result().state.own).toBeUndefined();
	});

	it("has a card for each, with its title and what its words open", async () => {
		announced(...ANNOUNCEMENTS);
		const [linked, plain] = cardsIn(await (await launch(ME)).open(ID));
		expect(linked?.announcement?.title).toBe("Letters are here");
		expect(
			linked?.announcement?.runs.flatMap(({ link, words }) =>
				link ? [[words, link.kind]] : []
			)
		).toEqual([
			["Write to someone you miss", "screen"],
			["how we made it", "web"],
			["tell us", "mail"],
		]);
		expect(plain?.announcement).toMatchObject({
			runs: [{ at: 0, link: null, words: "Quiet hours are back tonight." }],
			title: undefined,
		});
	});

	it("never asks who is typing in it, here or in the list", async () => {
		const app = await launch(ME);
		await app.connect();
		await app.open(ID);
		expect(server.watched).toContain("river");
		expect(server.watched).not.toContain(ID);
	});

	it("offers a reaction and Copy, of the title and the text, and nothing else", async () => {
		const screen = await (await launch(ME)).open(ID);
		const [, titled] = cardsIn(screen);
		expect(offered(screen, titled)).toEqual({
			actions: ["copy"],
			reacts: true,
		});
		expect(titled?.text).toBe("Letters are here\n\nWrite one tonight.");
	});

	it("has Copy alone for someone Xolace stopped from sending, and doesn't ask them to react", async () => {
		announced(TITLED);
		(server.chats[ID] as Chat).thread = { ...XOLACE_THREAD, canReact: false };
		const screen = await (await launch(ME)).open(ID);
		expect(offered(screen, cardsIn(screen)[0])).toEqual({
			actions: ["copy"],
			reacts: false,
		});
		expect(threadOf(screen).closed?.text).toBe("Only Xolace can write here.");
	});

	it("never draws one of a single emoji as a message of emoji", async () => {
		announced(announcement(1, "🎉"));
		const [card] = cardsIn(await (await launch(ME)).open(ID));
		expect(card?.big).toBe(false);
	});

	it("reads through the newest as it opens", async () => {
		await (await launch(ME)).open(ID);
		expect(phone.markRead.mock.calls.map(([args]) => args)).toEqual([
			{
				clerkUserId: ME,
				conversationId: ID,
				queued: false,
				throughItemId: TITLED.itemId,
			},
		]);
	});
});

describe("one that comes while its thread is open", () => {
	const NEWS = announcement(3, "Read it to someone.", { title: "New kits" });
	const said = () => phone.announce.mock.calls;
	const line = (text: string) => [`New from Xolace. ${text}`, { queue: true }];

	it("is read out once, by its title, or its text when it has none", async () => {
		const screen = await (await launch(ME)).open(ID);
		await shows(screen, NEWS, TITLED, FIRST);
		await shows(screen, NEWS, TITLED, FIRST);
		const plain = announcement(4, "Back at nine.");
		await shows(screen, plain, NEWS, TITLED, FIRST);
		expect(said()).toEqual([line("New kits"), line("Back at nine.")]);
	});

	it("waits while Help is over it, then is said once", async () => {
		const screen = await (await launch(ME)).open(ID);
		await covers(screen, true);
		await shows(screen, NEWS, TITLED, FIRST);
		expect(said()).toEqual([]);
		await covers(screen, false);
		await covers(screen, true);
		await covers(screen, false);
		expect(said()).toEqual([line("New kits")]);
	});

	it("isn't said when it was taken away meanwhile", async () => {
		const screen = await (await launch(ME)).open(ID);
		await covers(screen, true);
		await shows(screen, NEWS, TITLED, FIRST);
		const gone = { ...NEWS, parts: [], removed: "deleted", title: undefined };
		await shows(screen, gone as ServerItem, TITLED, FIRST);
		await covers(screen, false);
		expect(said()).toEqual([]);
	});

	it("waits while the phone is locked, then is said once", async () => {
		const screen = await (await launch(ME)).open(ID);
		phone.locked = true;
		await shows(screen, NEWS, TITLED, FIRST);
		expect(said()).toEqual([]);
		phone.locked = false;
		await shows(screen, NEWS, TITLED, FIRST);
		await shows(screen, NEWS, TITLED, FIRST);
		expect(said()).toEqual([line("New kits")]);
	});

	it("is one line with any that come with it, since Android says only the last of two", async () => {
		const screen = await (await launch(ME)).open(ID);
		const later = announcement(4, "Back at nine.");
		await shows(screen, later, NEWS, TITLED, FIRST);
		expect(said()).toEqual([line("New kits New from Xolace. Back at nine.")]);
	});

	it("isn't said of a message in any other chat", async () => {
		const screen = await (await launch(ME)).open("river");
		const river = server.chats.river as Chat;
		river.items = [{ ...NEWS, title: undefined }, ...river.items];
		screen.rerender(null);
		await settle();
		expect(said()).toEqual([]);
	});
});

describe("its reactions", () => {
	const THUMBS = { count: 1204, emoji: "👍", mine: false };
	const HEARTS = { count: 1, emoji: "❤️", mine: true };
	const withCounts = (...shown: Counts["shown"]) => ({
		...FIRST,
		counts: { others: 45, shown },
	});
	const countsIn = (screen: Screen) =>
		cardsIn(screen)[0]?.announcement?.counts?.shown.map(
			({ count, emoji, mine }) => `${emoji} ${count}${mine ? " mine" : ""}`
		);
	const react = async (screen: Screen, emoji: string | null) => {
		screen.result().actions.react(FIRST.itemId, emoji);
		await settle();
		screen.rerender(null);
	};
	/** What the server answers waits until this is called. */
	const holdsAnswers = () => {
		const answer = Promise.withResolvers<null>();
		phone.react.mockReturnValue(answer.promise);
		return answer;
	};

	it("count mine from the tap, once, in place of my last one, until the server has it", async () => {
		announced(withCounts(THUMBS, HEARTS));
		const answer = holdsAnswers();
		const screen = await (await launch(ME)).open(ID);
		await react(screen, "👍");
		expect(phone.react.mock.lastCall?.[0]).toMatchObject({
			clerkUserId: ME,
			conversationId: ID,
			emoji: "👍",
			itemId: FIRST.itemId,
		});
		expect(countsIn(screen)).toEqual(["👍 1205 mine"]);
		await react(screen, "🌱");
		expect(countsIn(screen)).toEqual(["👍 1204", "🌱 1 mine"]);

		await shows(
			screen,
			withCounts(
				{ ...THUMBS, count: 1300 },
				{ count: 7, emoji: "🌱", mine: true }
			)
		);
		expect(countsIn(screen)).toEqual(["👍 1300", "🌱 7 mine"]);
		answer.resolve(null);
		await settle();
		screen.rerender(null);
		expect(countsIn(screen)).toEqual(["👍 1300", "🌱 7 mine"]);
	});

	it("stay ten when mine is another, whose place the least used of them gives up", async () => {
		const ten = [..."👍🎉🌊🌙💜😮🔥🌱☕🌸"].map((emoji, index) => ({
			count: 20 - index,
			emoji,
			mine: false,
		}));
		announced(withCounts(...ten));
		holdsAnswers();
		const screen = await (await launch(ME)).open(ID);
		await react(screen, "🙏");
		const counts = cardsIn(screen)[0]?.announcement?.counts;
		expect(counts?.shown).toEqual([
			...ten.slice(0, 9),
			{ count: 1, emoji: "🙏", mine: true },
		]);
		expect(counts?.others).toBe(45 + 11);
	});

	it("keep their order while the server, which has mine already, is still to answer", async () => {
		announced(FIRST);
		holdsAnswers();
		const screen = await (await launch(ME)).open(ID);
		await react(screen, "❤️");
		await shows(screen, withCounts(HEARTS, { ...THUMBS, count: 1 }));
		expect(countsIn(screen)).toEqual(["❤️ 1 mine", "👍 1"]);
	});

	it("start with mine on one nobody reacted to, and lose it when it is taken off", async () => {
		announced(FIRST);
		holdsAnswers();
		const screen = await (await launch(ME)).open(ID);
		await react(screen, "🙏");
		expect(countsIn(screen)).toEqual(["🙏 1 mine"]);
		await react(screen, null);
		expect(countsIn(screen)).toEqual([]);
	});

	it("never have mine twice in a chat between two, which says who reacted", async () => {
		holdsAnswers();
		const screen = await (await launch(ME)).open("river");
		const [hi] = cardsIn(screen);
		screen.result().actions.react(hi?.itemId as never, "🙏");
		await settle();
		screen.rerender(null);
		expect(cardsIn(screen)[0]).toMatchObject({
			announcement: undefined,
			reactions: [{ emoji: "🙏", mine: true }],
		});
	});

	it("need a connection, which the tap says", async () => {
		const app = await launch(ME);
		const screen = await app.open(ID);
		server.online = false;
		screen.rerender(null);
		await react(screen, "🙏");
		expect(phone.react).not.toHaveBeenCalled();
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
		expect(countsIn(screen)).toBeUndefined();
	});

	it("are said after the card, in full, with mine by itself", () => {
		const counts = { others: 1045, shown: [THUMBS, HEARTS] };
		expect(spokenCounts(counts)).toEqual([
			"Reactions: 👍 1,204, ❤️ 1, 1,045 others",
			"You reacted ❤️",
		]);
		expect(spokenCounts({ others: 1, shown: [THUMBS] })).toEqual([
			"Reactions: 👍 1,204, 1 other",
		]);
		expect(spokenCounts({ others: 0, shown: [THUMBS] })).toEqual([
			"Reactions: 👍 1,204",
		]);
		expect(spokenCounts(undefined)).toEqual([]);
	});

	it.each([
		[999, "999"],
		[1000, "1K"],
		[1299, "1.2K"],
		[12_040, "12K"],
		[99_999, "99.9K"],
		[999_999, "999K"],
		[1_250_000, "1.2M"],
	])("draw %d as %s, never more than there are", (count, short) => {
		expect(shortCount(count)).toBe(short);
	});
});

describe("one that staff edit or delete", () => {
	const EDITED = {
		...TITLED,
		edited: true,
		parts: [{ text: "Write two tonight.", type: "text" as const }],
	};
	/** Staff did it: the phones that keep a copy hear by the revision. */
	const nowHas = (...items: ServerItem[]) => {
		const { thread } = server.chats[ID] as Chat;
		server.chats[ID] = {
			items,
			thread: { ...thread, revision: thread.revision + 1 },
		};
	};
	const textsNow = (screen: Screen) => cardsIn(screen).map(({ text }) => text);
	/** Scrolls up: only then is anything counted as new below. */
	const readsHigherUp = (screen: Screen) => {
		const state = { isWithinMaintainScrollAtEndThreshold: false };
		const list = { getState: () => ({ ...state, listen: () => vi.fn() }) };
		act(() =>
			screen.result().actions.setList(list as unknown as LegendListRef)
		);
	};
	const menuOn = async (screen: Screen) => {
		const { useMessageMenu } = await import("./thread/menu/use-message-menu");
		const now = () => threadOf(screen);
		const menu = renderHook(() => useMessageMenu(now().rows, canIn(now())), 0);
		onTestFinished(menu.unmount);
		const row = cardsIn(screen).at(-1) as MessageRow;
		await act(() =>
			menu.result().hold.open({
				at: NOW.getTime(),
				frame: { height: 900, width: 300, x: 20, y: -300 },
				id: row.id,
				offers: offersOf(row, canIn(now()), NOW.getTime()),
				text: row.text,
			})
		);
		menu.rerender(1);
		expect(menu.result().menu?.row.id).toBe(row.id);
		return () => {
			menu.rerender(2);
			return menu.result().menu;
		};
	};

	it("changes in the open thread, marked, and isn't said or counted as new", async () => {
		const screen = await (await launch(ME)).open(ID);
		readsHigherUp(screen);
		await shows(screen, EDITED, FIRST);
		expect(textsNow(screen)).toEqual([
			"Quiet hours are back tonight.",
			"Letters are here\n\nWrite two tonight.",
		]);
		expect(cardsIn(screen).map(({ edited }) => edited)).toEqual([
			undefined,
			true,
		]);
		expect(phone.announce).not.toHaveBeenCalled();
		expect(phone.tap).not.toHaveBeenCalled();
		expect(screen.result().state.unseen).toBe(0);
	});

	it("closes the menu that is open on it, whose words it no longer says", async () => {
		const screen = await (await launch(ME)).open(ID);
		const menu = await menuOn(screen);
		await shows(screen, { ...TITLED, counts: { others: 0, shown: [] } }, FIRST);
		expect(menu()).not.toBeNull();
		await shows(screen, EDITED, FIRST);
		expect(menu()).toBeNull();
	});

	it("goes from the open thread with its menu, and nothing is left in its place", async () => {
		const screen = await (await launch(ME)).open(ID);
		const menu = await menuOn(screen);
		await shows(screen, FIRST);
		expect(menu()).toBeNull();
		expect(textsNow(screen)).toEqual(["Quiet hours are back tonight."]);
		expect(phone.announce).not.toHaveBeenCalled();
	});

	it("isn't counted as new below once it is gone, while they read further up", async () => {
		const screen = await (await launch(ME)).open(ID);
		readsHigherUp(screen);
		const third = announcement(3, "Third.");
		const fourth = announcement(4, "Fourth.");
		await shows(screen, fourth, third, TITLED, FIRST);
		expect(screen.result().state.unseen).toBe(2);
		await shows(screen, fourth, TITLED, FIRST);
		expect(screen.result().state.unseen).toBe(1);
		await shows(screen, TITLED, FIRST);
		expect(screen.result().state.unseen).toBe(0);
	});

	it("says that there are none once the only one is deleted, but not while it is still asked", async () => {
		announced(FIRST);
		const screen = await (await launch(ME)).open(ID);
		const notes = () =>
			threadOf(screen).rows.flatMap((row) =>
				row.kind === "note" ? [row.text] : []
			);
		expect(notes()).toEqual([]);
		await shows(screen);
		expect(notes()).toEqual(["No announcements right now"]);
	});

	it("reaches the copy on a phone that was away, without its thread being opened", async () => {
		const app = await launch(ME);
		await app.connect();
		await textsIn(app, ID);
		server.online = false;
		await app.update();
		nowHas({ ...FIRST, edited: true, title: "Tonight" });
		await app.comesBack();
		await settle();
		server.online = false;
		const later = await launch(ME);
		expect(await textsIn(later, ID)).toEqual([
			"Tonight\n\nQuiet hours are back tonight.",
		]);
		expect((await listOf(later)).xolace?.title).toBe("Tonight");
	});

	it("takes the row and the copy with it when it was the only one", async () => {
		announced(FIRST);
		const app = await launch(ME);
		await app.connect();
		await textsIn(app, ID);
		nowHas();
		// As the server's inbox does: no row before anything is announced, nor after all of it went.
		const { [ID]: _, ...chats } = server.chats;
		server.chats = chats;
		await app.comesBack();
		await settle();
		server.online = false;
		const later = await launch(ME);
		expect((await listOf(later)).xolace).toBeUndefined();
		expect(await textsIn(later, ID)).toBe("loading");
	});
});

describe("a link", () => {
	const WEB = { kind: "web", url: "https://example.com/a" } as const;
	const MAIL = { kind: "mail", url: "mailto:hello@example.com" } as const;

	it.each([WEB, MAIL])("of $kind leaves the app", async (link) => {
		const screen = await (await launch(ME)).open(ID);
		screen.result().actions.openLink(link);
		await settle();
		expect(phone.openURL).toHaveBeenCalledWith(link.url);
		expect(phone.toast).not.toHaveBeenCalled();
	});

	it("says so when nothing on the phone can open it", async () => {
		phone.openURL.mockRejectedValue(new Error("No activity can take it"));
		const screen = await (await launch(ME)).open(ID);
		screen.result().actions.openLink(MAIL);
		await settle();
		expect(phone.toast).toHaveBeenCalledWith("Couldn't open that link");
	});

	it("to a screen goes there, in the app", async () => {
		const screen = await (await launch(ME)).open(ID);
		screen.result().actions.openLink({ kind: "screen", path: "letters" });
		expect(phone.went).toEqual(["/letters"]);
		expect(phone.openURL).not.toHaveBeenCalled();
	});

	it("to a screen inside another brings that one along, to go back to", async () => {
		const screen = await (await launch(ME)).open(ID);
		const path = "settings/notifications";
		screen.result().actions.openLink({ kind: "screen", path });
		expect(phone.pushed).toEqual([{ href: `/${path}`, withAnchor: true }]);
	});

	it.each(["today", "explore", "make", "you"] as const)(
		"to the %s tab leaves the thread, with no second set of tabs over it",
		async (path) => {
			const screen = await (await launch(ME)).open(ID);
			screen.result().actions.openLink({ kind: "screen", path });
			expect(phone.went).toEqual([`/${path}`]);
			expect(phone.pushed).toEqual([]);
		}
	);

	it("to a screen inside a tab brings the tab's first along, to go back to", async () => {
		const screen = await (await launch(ME)).open(ID);
		const path = "explore/library";
		screen.result().actions.openLink({ kind: "screen", path });
		expect(phone.dismissed).toEqual([{ href: `/${path}`, withAnchor: true }]);
		expect(phone.pushed).toEqual([]);
	});

	it.each(ANNOUNCEMENT_SCREENS)("to %s has a screen to go to", (path) => {
		const app = join(import.meta.dirname, "../../app/(protected)");
		const files = ["", "(tabs)"].flatMap((group) => [
			join(app, group, `${path}.tsx`),
			join(app, group, path, "index.tsx"),
		]);
		expect(files.some((file) => existsSync(file))).toBe(true);
	});
});

describe("this phone's copy", () => {
	const inTheCopy = async () => {
		const app = await launch(ME);
		await app.connect();
		await textsIn(app, ID);
		server.online = false;
	};

	it("has the row and the thread on a cold start with no signal", async () => {
		await inTheCopy();
		const app = await launch(ME);
		expect((await listOf(app)).xolace?.title).toBe("Letters are here");
		const screen = await app.open(ID);
		expect(threadOf(screen)).toMatchObject({ name: "Xolace", official: true });
		expect(cardsIn(screen).map((row) => row.announcement?.title)).toEqual([
			undefined,
			"Letters are here",
		]);
		expect(screen.result().state.own).toBeUndefined();
	});

	it("opens before Clerk can say who it is. Its links out work; those into the app say why not", async () => {
		await inTheCopy();
		const gate = await (await launch(undefined)).cantReach();
		const screen = await gate.open(ID);
		expect(threadOf(screen).name).toBe("Xolace");
		const { openLink } = screen.result().actions;
		openLink({ kind: "screen", path: "letters" });
		expect(phone.went).toEqual([]);
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
		openLink({ kind: "screen", path: "crisis-resources" });
		expect(phone.went).toEqual(["/need-help"]);
	});

	it("goes with the account", async () => {
		await inTheCopy();
		const app = await launch(SOMEONE_ELSE);
		expect((await app.connect()).phase).toBe("loading");
		expect(await textsIn(app, ID)).toBe("loading");
	});
});
