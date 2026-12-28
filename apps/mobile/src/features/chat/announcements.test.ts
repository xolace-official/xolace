/** What Xolace tells everyone: its row in Connect, its thread, its links, and this phone's copy. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ANNOUNCEMENT_SCREENS } from "@xolace/backend/shared";
import { beforeEach, describe, expect, it } from "vitest";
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
import { offersOf } from "./thread/menu/offers";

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
			closed: { locked: true, text: "Only Xolace can write here." },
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
		expect(plain?.announcement).toEqual({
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

	it("offers Copy alone, of the title and the text", async () => {
		const [, titled] = cardsIn(await (await launch(ME)).open(ID));
		if (!titled) {
			throw new Error("no card");
		}
		expect(offersOf(titled, false, NOW.getTime())).toEqual({
			actions: ["copy"],
			reacts: false,
		});
		expect(titled.text).toBe("Letters are here\n\nWrite one tonight.");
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
