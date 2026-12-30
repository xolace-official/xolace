/**
 * What a tapped notification does to what is open, by the screens open beneath each other. Here
 * are the kinds of notification; `notification-tap.test.ts` has where each leads.
 */
import { describe, expect, it } from "vitest";
import { notificationTapPlan } from "./notification-tap";
import type { OpenScreens } from "./sheets-on-tap";

interface Opened {
	key?: string;
	name: string;
	params?: object;
	state?: { key: string; routes: Opened[] };
}

const TABS: Opened = {
	name: "(tabs)",
	state: { key: "tabs", routes: [{ name: "today" }] },
};

/** These over the tabs, last on top, as expo-router nests them. */
const over = (...screens: (Opened | string)[]): OpenScreens => ({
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
							routes: [TABS, ...screens].map((screen) =>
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

describe("a tap with something open that must stay", () => {
	it.each(["voice-vent", "talk", "crisis-resources", "session-end"])(
		"keeps %s, under a sheet and under a page",
		(held) => {
			for (const above of ["talk-style", "kindling"]) {
				const plan = tap(DECLINED, over(held, above), `/${above}`);
				expect(closed(plan)).toEqual(
					above === "talk-style" ? ["talk-style-1"] : []
				);
				// `dismissTo` would take it away.
				expect(plan.navigation?.action).toBe("navigate");
				expect(tap(NUDGE, over(held, above), `/${above}`)).toEqual({
					banner: { content: "Hi", notificationId: "n1" },
					logId: "n1",
				});
			}
		}
	);

	it.each(["feedback", "xolacer-edit", "a-sheet-nobody-placed"])(
		"keeps %s and all beneath it",
		(name) => {
			const plan = tap(MESSAGE, over("xolacers", name), `/${name}`);
			expect(closed(plan)).toEqual([]);
			expect(plan.navigation?.action).toBe("navigate");
		}
	);

	it("doesn't take away a sheet that stays, to get to the chats", () => {
		const plan = tap(DECLINED, over("feedback"), "/feedback");
		expect(plan.navigation?.action).toBe("navigate");
		expect(tap(NUDGE, over("feedback"), "/feedback").navigation).toBe(
			undefined
		);
	});

	it("keeps a sheet whose step in front stays, and closes it on another step", () => {
		const finding = (step: string): Opened => ({
			key: "xolacers-1",
			name: "xolacers",
			state: {
				key: "in-xolacers",
				routes: [
					{ key: "index-1", name: "index" },
					{ key: "step-1", name: step },
				],
			},
		});
		expect(closed(tap(MESSAGE, over(finding("primer"))))).toEqual([]);
		expect(closed(tap(MESSAGE, over(finding("[profileId]"))))).toEqual([
			"xolacers-1",
		]);
	});

	it("shows a new insight only as a banner over it", () => {
		const insight = { logId: "n1", type: "domain_unlock" };
		expect(tap(insight, over("feedback"), "/feedback").navigation).toBe(
			undefined
		);
		expect(tap(insight, over(), "/today").navigation).toBeDefined();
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

describe("a tap that goes nowhere", () => {
	it("closes nothing", () => {
		const root = over("xolacers");
		expect(closed(tap({ type: "badge" }, root))).toEqual([]);
		expect(closed(tap(NUDGE, over(chat("c1"), "xolacers")))).toEqual([]);
	});

	it("stays on Reflect with a sheet over it, as without one", () => {
		expect(tap(NUDGE, over("reflect", "xolacers")).navigation).toBeUndefined();
	});
});
