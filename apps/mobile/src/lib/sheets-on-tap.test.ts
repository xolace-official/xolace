/**
 * What a tapped notification does to what is open, by the screens open beneath each other. Here
 * are the kinds of notification; `notification-tap.test.ts` has where each leads.
 */
import { afterEach, describe, expect, it } from "vitest";
import { addWriter } from "./kept-words";
import { notificationTapPlan } from "./notification-tap";
import { addHelp } from "./open-help";
import type { OpenScreens } from "./sheets-on-tap";

interface Opened {
	key?: string;
	name: string;
	params?: object;
	state?: { index?: number; key: string; routes: Opened[] };
}

const TAB_NAMES = ["today", "explore", "connect", "you"];
const tabs = (inFront: string): Opened => ({
	name: "(tabs)",
	state: {
		index: TAB_NAMES.indexOf(inFront),
		key: "tabs",
		routes: TAB_NAMES.map((name) => ({ name })),
	},
});
const TABS = tabs("today");

/** These in the signed-in stack, last on top, as expo-router nests them. */
const stackOf = (...screens: (Opened | string)[]): OpenScreens => ({
	key: "root",
	routes: [
		{
			name: "__root",
			state: {
				key: "app",
				routes: [
					{
						name: "(protected)",
						state: {
							key: "stack",
							routes: screens.map((screen) =>
								typeof screen === "string"
									? { key: `${screen}-1`, name: screen }
									: screen
							),
						},
					},
				],
			},
		},
	],
});
const over = (...screens: (Opened | string)[]) => stackOf(TABS, ...screens);
const chat = (conversationId: string): Opened => ({
	key: `chat-${conversationId}`,
	name: "chat/[conversationId]",
	params: { conversationId },
});

const tap = (
	data: Record<string, unknown>,
	root: OpenScreens,
	pathname = "/xolacers"
) => notificationTapPlan(data, "Hi", 7, pathname, root);
const closed = (plan: ReturnType<typeof tap>) =>
	plan.closes?.map(({ source }) => source) ?? [];

const MESSAGE = { conversationId: "c1", type: "chat_message" };
const DECLINED = { requestId: "r1", type: "chat_declined" };
const REQUEST = { requestId: "r1", type: "chat_request" };
const LETTER = { letterId: "l1", type: "letter_for_you" };
const NUDGE = { logId: "n1", type: "gentle_return" };

const LEADS_SOMEWHERE: [string, Record<string, unknown>][] = [
	["a message", MESSAGE],
	["an announcement", { conversationId: "c1", type: "chat_announcement" }],
	["a yes", { conversationId: "c1", requestId: "r1", type: "chat_accepted" }],
	[
		"a chat picked back up",
		{ conversationId: "c1", type: "chat_picked_back_up" },
	],
	["a request", REQUEST],
	["a no", DECLINED],
	["a request that ran out", { requestId: "r1", type: "chat_expired" }],
	["an old request", { conversationId: "c1", type: "chat_request" }],
	["the old channel", { conversationId: "", type: "xolace_message" }],
	["a letter", LETTER],
	["a letter that was read", { type: "letter_received" }],
	["news of a kit", { type: "kit_news" }],
	["a claimed gift", { type: "gift_claimed" }],
	["a piece", { pieceId: "p1", type: "piece_ready" }],
	["kindling", { type: "kindling_ready" }],
	["an achievement", { type: "achievement" }],
	["a quote", { quoteId: "q1", screen: "quotes" }],
];

describe("a tap with a sheet open", () => {
	it.each(LEADS_SOMEWHERE)("closes the sheet for %s", (_, data) => {
		const plan = tap(data, over("xolacers"));
		expect(plan.closes).toEqual([{ source: "xolacers-1", target: "stack" }]);
		expect(plan.navigation).toBeDefined();
	});

	it.each(LEADS_SOMEWHERE)("closes nothing for %s with no sheet", (_, data) => {
		expect(closed(tap(data, over(), "/today"))).toEqual([]);
		expect(closed(tap(data, over("kindling"), "/kindling"))).toEqual([]);
	});

	it("closes both of two sheets, the one on top first", () => {
		expect(closed(tap(MESSAGE, over("chat/whats-new", "xolacers")))).toEqual([
			"xolacers-1",
			"chat/whats-new-1",
		]);
	});

	it("closes a sheet over a page of its own stack, and the one over that", () => {
		const settings = {
			key: "settings-1",
			name: "settings",
			state: {
				key: "in-settings",
				routes: [
					{ key: "index-1", name: "index" },
					{ key: "reach-1", name: "reach" },
				],
			},
		};
		expect(tap(MESSAGE, over(settings, "avatar")).closes).toEqual([
			{ source: "avatar-1", target: "stack" },
			{ source: "reach-1", target: "in-settings" },
		]);
	});

	it("closes the update notice, which is over the whole app", () => {
		const root = {
			key: "app",
			routes: [...over().routes, { key: "update-1", name: "update" }],
		};
		expect(tap(MESSAGE, root).closes).toEqual([
			{ source: "update-1", target: "app" },
		]);
	});
});

describe("a tap with a rating, the player or the page before a first request open", () => {
	it.each(["chat/rate/[conversationId]", "rate/[conversationId]", "player"])(
		"closes %s",
		(name) => {
			const plan = tap(DECLINED, over(name), "/rate/c1");
			expect(closed(plan)).toEqual([`${name}-1`]);
			expect(plan.navigation?.action).toBe("dismissTo");
		}
	);

	it("closes the whole sheet a step is in", () => {
		const finding = {
			key: "xolacers-1",
			name: "xolacers",
			state: {
				key: "in-xolacers",
				routes: [
					{ key: "index-1", name: "index" },
					{ key: "primer-1", name: "primer" },
				],
			},
		};
		expect(closed(tap(MESSAGE, over(finding)))).toEqual(["xolacers-1"]);
	});
});

describe("a tap with a sheet over a chat", () => {
	it("goes back to the same chat, and to another in its place", () => {
		for (const open of ["c1", "c2"]) {
			const plan = tap(MESSAGE, over(chat(open), "xolacers"));
			expect(closed(plan)).toEqual(["xolacers-1"]);
			// `navigate` keeps the chat in front if it is this one.
			expect(plan.navigation?.action).toBe("navigate");
		}
	});
});

describe("a tap with a sheet that is where it leads", () => {
	const request = {
		key: "request-1",
		name: "chat/request/[requestId]",
		params: { requestId: "r1" },
	};
	it("leaves a request open, and closes what is over it", () => {
		expect(closed(tap(REQUEST, over(request)))).toEqual([]);
		expect(closed(tap(REQUEST, over(request, "xolacers")))).toEqual([
			"xolacers-1",
		]);
	});

	it("closes someone else's request, which would stay under this one", () => {
		const other = { ...request, params: { requestId: "r2" } };
		expect(closed(tap(REQUEST, over(other), "/chat/request/r2"))).toEqual([
			"request-1",
		]);
	});

	it("closes a request that it doesn't lead to", () => {
		const plan = tap(DECLINED, over(request), "/chat/request/r1");
		expect(closed(plan)).toEqual(["request-1"]);
		expect(plan.navigation?.action).toBe("dismissTo");
	});

	it("goes back to the letter under the sheet, not to a second copy of it", () => {
		const reading = (id: string) => ({
			key: "letter-1",
			name: "letters/read/[id]",
			params: { id },
		});
		const action = (id: string) =>
			tap(LETTER, over(reading(id), "letters/report")).navigation?.action;
		expect(action("l1")).toBe("navigate");
		expect(action("l2")).toBe("push");
	});
});

/** Those that lead to the chat list, which has no way back to what is under it. */
const TO_CHATS: [string, Record<string, unknown>][] = [
	["a no", DECLINED],
	["a request that ran out", { requestId: "r1", type: "chat_expired" }],
	["an old request", { conversationId: "c1", type: "chat_request" }],
	["an old no", { conversationId: "c1", type: "chat_declined" }],
	["an old yes that names no chat", { type: "chat_accepted" }],
];
const nowhere = (what: string) => ({
	waits:
		{ "a request that ran out": "news", "an old request": "request" }[what] ??
		"answer",
});
/** Every screen a tap must leave where it is. */
const STAYS = [
	"age-gate",
	"check-in",
	"crisis-resources",
	"kits/link",
	"kits/make",
	"kits/share",
	"kits/timer",
	"more-talk-time",
	"peer-reflections",
	"pieces/sections",
	"session-end",
	"settings/delete",
	"sit-with-this",
	"talk",
	"trusted-bridge",
	"upgrade",
	"voice-vent",
];

describe("a tap with something open that must stay", () => {
	it.each(TO_CHATS)("goes nowhere for %s", (what, data) => {
		for (const name of STAYS) {
			for (const root of [
				over(name),
				over(name, "talk-style"),
				over(name, "kindling"),
				over(name, chat("c2")),
			]) {
				expect(tap(data, root, `/${name}`)).toEqual(nowhere(what));
			}
		}
	});

	it("opens what has Back over it: a chat, a request, a letter, an announcement", () => {
		const announced = { conversationId: "c1", type: "chat_announcement" };
		for (const name of STAYS) {
			for (const data of [MESSAGE, REQUEST, LETTER, announced]) {
				const { closes, navigation } = tap(data, over(name), `/${name}`);
				expect(closes).toBeUndefined();
				expect(["navigate", "push"]).toContain(navigation?.action);
			}
		}
	});

	it("closes a sheet over it for a chat, and leaves a nudge as a banner", () => {
		for (const name of STAYS) {
			const root = over(name, "talk-style");
			expect(closed(tap(MESSAGE, root, "/talk-style"))).toEqual([
				"talk-style-1",
			]);
			expect(tap(NUDGE, root, "/talk-style")).toEqual({
				banner: { content: "Hi", notificationId: "n1" },
				logId: "n1",
			});
		}
	});

	it.each(TO_CHATS)("goes down to the chats from a chat for %s", (_, data) => {
		for (const open of [chat("c2"), "xolace-channel"]) {
			for (const root of [over(open), over(open, "xolacers")]) {
				// Not `navigate`, which opens a second set of tabs over it.
				expect(tap(data, root, "/chat/c2").navigation?.action).toBe(
					"dismissTo"
				);
			}
		}
	});

	it.each(TO_CHATS)(
		"leaves what a chat has open over it for %s",
		(what, data) => {
			for (const name of [...STAYS, "chat/report"]) {
				const plan = tap(data, over(chat("c2"), name), `/${name}`);
				expect(plan).toEqual(nowhere(what));
			}
		}
	);

	// Session end's "you/steadiness" opens the tabs again, which an iPhone can't leave.
	it("lets a tap through once the tabs are open again over it", () => {
		const again = { ...TABS, key: "tabs-2" };
		for (const name of STAYS) {
			for (const root of [
				over(name, again),
				over(name, again, "kindling"),
				over(name, again, chat("c2")),
			]) {
				for (const [, data] of TO_CHATS) {
					expect(tap(data, root, "/you/steadiness")).toMatchObject({
						navigation: { action: "dismissTo" },
					});
				}
			}
			const home = tap(NUDGE, over(name, again), "/you/steadiness");
			expect(home.navigation).toEqual({ action: "home" });
			// Not what is over those tabs.
			const held = tap(DECLINED, over("session-end", again, name), `/${name}`);
			expect(held.navigation).toBeUndefined();
		}
	});

	it("shows a new insight only as a banner over it", () => {
		const insight = { logId: "n1", type: "domain_unlock" };
		expect(tap(insight, over("kits/share"), "/kits/share").navigation).toBe(
			undefined
		);
		expect(tap(insight, over(), "/today").navigation).toBeDefined();
	});

	it.each([
		["a nudge", NUDGE],
		["a new insight", { logId: "n1", type: "domain_unlock" }],
	])("closes the player for %s, though its path is a held one", (_, data) => {
		const plan = tap(data, over("player"), "/player");
		expect(closed(plan)).toEqual(["player-1"]);
		expect(plan.navigation).toBeDefined();
		expect(tap(data, over(chat("c1"), "player"), "/player").navigation).toBe(
			undefined
		);
	});

	it("closes what is over a sheet that stays", () => {
		expect(
			closed(tap(MESSAGE, over("check-in", "check-in-tool"), "/check-in-tool"))
		).toEqual(["check-in-tool-1"]);
	});

	it("goes down to the chats past a chat, whose words are kept", () => {
		const plan = tap(DECLINED, over(chat("c2"), "kindling"), "/kindling");
		expect(plan.navigation?.action).toBe("dismissTo");
	});
});

describe("a tap with a sheet that holds words", () => {
	const SHEETS = [
		"chat/report",
		"feedback",
		"gift-code",
		"kits/edit-item",
		"kits/make/item",
		"ratings/tell-us",
		"xolacer-edit",
	];
	const leave: (() => void)[] = [];
	const opens = (name: string, stays = false) => {
		leave.push(addWriter(`${name}-1`, () => ({ keep: () => true, stays })));
		return over("xolacers", name);
	};
	afterEach(() => {
		for (const close of leave.splice(0)) {
			close();
		}
	});

	it.each(SHEETS)("closes %s once it can keep them", (name) => {
		const plan = tap(DECLINED, opens(name), `/${name}`);
		expect(closed(plan)).toEqual([`${name}-1`, "xolacers-1"]);
		expect(plan.navigation?.action).toBe("dismissTo");
	});

	it.each(SHEETS)("keeps %s while it sends them, or can't", (name) => {
		for (const root of [over("xolacers", name), opens(name, true)]) {
			const plan = tap(MESSAGE, root, `/${name}`);
			expect(closed(plan)).toEqual([]);
			expect(plan.navigation?.action).toBe("navigate");
			expect(tap(DECLINED, root, `/${name}`)).toEqual({ waits: "answer" });
		}
	});

	it("keeps the kit an item is for, which isn't saved yet", () => {
		opens("kits/make/item");
		const making = {
			key: "make-1",
			name: "kits/make",
			state: {
				key: "in-make",
				routes: [
					{ key: "index-1", name: "index" },
					{ key: "kits/make/item-1", name: "item" },
				],
			},
		};
		const plan = tap(MESSAGE, over(making), "/kits/make/item");
		expect(plan.closes).toEqual([
			{ source: "kits/make/item-1", target: "in-make" },
		]);
		expect(plan.navigation?.action).toBe("navigate");
		// Its own help is open only while it is in front, so not under a chat.
		for (const root of [over(making), over(making, chat("c2"))]) {
			expect(tap(DECLINED, root, "/kits/make/item").navigation).toBeUndefined();
		}
	});

	it("doesn't take them away from under a page", () => {
		opens("feedback");
		const root = over("feedback", "release-notes");
		const under = tap(MESSAGE, root, "/release-notes");
		expect(closed(under)).toEqual([]);
		expect(under.navigation?.action).toBe("navigate");
		expect(tap(DECLINED, root, "/release-notes")).toEqual({
			waits: "answer",
		});
	});
});

describe("crisis help drawn inside a page", () => {
	const PAGES = [
		"pieces/compose",
		"settings/gifts",
		"letters/write",
		"kits/submit",
		"kits/appeal",
		"kits/[kitId]",
		"reflect",
	];
	const TAKES_AWAY: [string, Record<string, unknown>][] = [
		["a no", DECLINED],
		["a request that ran out", { requestId: "r1", type: "chat_expired" }],
		["an old request", { conversationId: "c1", type: "chat_request" }],
		["a nudge", NUDGE],
		["a milestone", { logId: "n1", type: "milestone" }],
		["a streak", { logId: "n1", type: "streak_milestone" }],
	];
	it.each(TAKES_AWAY)(
		"stays in front for %s, on every such page",
		(_, data) => {
			const close = addHelp();
			const plans = PAGES.map((page) => tap(data, over(page), `/${page}`));
			plans.push(
				tap(data, over("pieces/compose", "kindling"), "/kindling"),
				tap(data, over("pieces/compose", "xolacers"), "/xolacers"),
				tap(data, over("pieces/compose", { ...TABS, key: "tabs-2" }), "/you")
			);
			close();
			// Not under the chats either: a second set of tabs has no way back.
			for (const plan of plans) {
				expect(plan.navigation).toBeUndefined();
				expect(plan.closes).toBeUndefined();
			}
		}
	);

	it("leaves a nudge as a banner, and lets a chat open over it", () => {
		const close = addHelp();
		const open = over("pieces/compose");
		const nudge = tap(NUDGE, open, "/pieces/compose");
		const message = tap(MESSAGE, open, "/pieces/compose");
		close();
		expect(nudge.banner).toBeDefined();
		expect(message.navigation?.action).toBe("navigate");
	});

	it("holds the page only while it is open", () => {
		addHelp()();
		const open = over("pieces/compose");
		for (const [data, action] of [
			[DECLINED, "dismissTo"],
			[NUDGE, "home"],
		] as const) {
			const plan = tap(data, open, "/pieces/compose");
			expect(plan.navigation?.action).toBe(action);
		}
	});
});

describe("a tap that goes nowhere", () => {
	/** In front with nothing to leave alone: the tap takes them to what it is about. */
	const FREE: [string, OpenScreens, string][] = [
		...TAB_NAMES.map((name): [string, OpenScreens, string] => [
			`the ${name} tab`,
			stackOf(tabs(name)),
			`/${name}`,
		]),
		["an ordinary page", over("release-notes"), "/release-notes"],
		["a sheet that closes", over("xolacers"), "/xolacers"],
		["a chat", over(chat("c2")), "/chat/c2"],
	];
	it.each(FREE)("opens Connect from %s, and says nothing", (_, root, path) => {
		for (const [, data] of TO_CHATS) {
			const plan = tap(data, root, path);
			expect(plan.navigation).toMatchObject({ action: "dismissTo" });
			expect(plan).not.toHaveProperty("waits");
		}
	});

	it("says something waits only for what is in Connect", () => {
		for (const [, data] of LEADS_SOMEWHERE) {
			for (const root of [over(), over("xolacers"), over(chat("c2"))]) {
				expect(tap(data, root)).not.toHaveProperty("waits");
			}
		}
		for (const data of [MESSAGE, REQUEST, LETTER, NUDGE]) {
			const plan = tap(data, over("crisis-resources"), "/crisis-resources");
			expect(plan).not.toHaveProperty("waits");
		}
	});

	it("closes nothing", () => {
		const root = over("xolacers");
		expect(closed(tap({ type: "badge" }, root))).toEqual([]);
		expect(closed(tap(NUDGE, over(chat("c1"), "xolacers")))).toEqual([]);
	});

	it("stays on Reflect with a sheet over it, as without one", () => {
		expect(tap(NUDGE, over("reflect", "xolacers")).navigation).toBeUndefined();
	});
});

describe("the reminder of a kept question", () => {
	const REMINDER = { keptId: "k1", logId: "l1", type: "gentle_return" };
	const reflect = { params: { kept: "k1" }, pathname: "/reflect" };

	it.each([
		["opens Reflect with it", over(), "/today", "navigate"],
		[
			"asks it in the Reflect in front",
			over("reflect"),
			"/reflect",
			"dismissTo",
		],
		[
			"goes back to the Reflect beneath, never a second one",
			over("reflect", "settings"),
			"/settings",
			"dismissTo",
		],
	])("%s", (_, root, pathname, action) => {
		expect(tap(REMINDER, root, pathname)).toEqual({
			logId: "l1",
			navigation: { action, href: reflect },
		});
	});

	it("leaves what they are in the middle of, and keeps its banner", () => {
		for (const name of ["talk", "crisis-resources", "session-end"]) {
			expect(tap(REMINDER, over("reflect", name), `/${name}`)).toEqual({
				banner: { content: "Hi", notificationId: "l1" },
				logId: "l1",
			});
		}
	});
});
