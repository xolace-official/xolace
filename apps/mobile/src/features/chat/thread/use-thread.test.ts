/** Sending through the data hook, on a fake server: what the thread shows, and what PostHog hears. */
import type { LegendListRef } from "@legendapp/list/react-native";
import { type FunctionReference, getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import {
	afterAll,
	beforeEach,
	describe,
	expect,
	it,
	onTestFinished,
	vi,
} from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { canIn } from "../chat-model";
import {
	ACCEPTED,
	at,
	card,
	FIRST_VIEW,
	message,
	NOW,
	saidAbove,
	THREAD,
} from "../dev/fixtures";
import type { TimelineItem } from "../item-text";
import { startEdit } from "../outbox/drafts";
import { apartFrom, needsServer, offersOf } from "./menu/offers";

const phone = vi.hoisted(() => ({
	acted: vi.fn(),
	alert: vi.fn(),
	announce: vi.fn(),
	announceAfterHelp: vi.fn(),
	cantReach: false,
	capture: vi.fn(),
	copy: vi.fn(),
	focused: true,
	locked: false,
	markRead: vi.fn(),
	/** What the clock of the screens that tick by the minute says. */
	minute: 0,
	offline: false,
	openURL: vi.fn(),
	os: "ios",
	push: vi.fn(),
	/** What waits for the chat to be in front again. */
	refocus: new Set<() => void>(),
	send: vi.fn(),
	tap: vi.fn(),
	toast: vi.fn(),
	typing: vi.fn(),
}));
const server = vi.hoisted(() => ({
	/** What it knows of their age, once they told it. */
	age: "unknown",
	/** What it answers for the part of the chat around an item: nothing yet when it isn't here. */
	around: {} as Record<string, unknown>,
	composer: { state: "can_send" } as object,
	elsewhere: 0,
	historyBeforeFlip: undefined as true | undefined,
	items: [] as unknown[],
	live: true,
	loadMore: vi.fn(),
	own: { archived: false } as object,
	revision: 1,
	role: "seeker",
	status: "Exhausted",
	threadStatus: "open",
	typing: null as object | null,
	xolacerProfileId: undefined as string | undefined,
	youBlocked: undefined as true | undefined,
}));

/** While chat is off the server refuses everything but `status`, and the refusal is thrown. */
const refusedWhenOff = (name: string | undefined, args: unknown) => {
	if (!server.live && name !== "status" && args !== "skip") {
		throw new Error(`${name} was asked while chat is off`);
	}
};

/** The same answer keeps its identity, as Convex's does. */
const lastAnswers = new Map<string, { json: string; value: unknown }>();
function sameAnswer(name: string, value: unknown) {
	const json = JSON.stringify(value);
	const last = lastAnswers.get(name);
	if (last && last.json === json) {
		return last.value;
	}
	lastAnswers.set(name, { json, value });
	return value;
}

vi.mock("convex/react", () => ({
	useMutation: (mutation: FunctionReference<"mutation">) => {
		const name = getFunctionName(mutation).split(":")[1] ?? "";
		const ask = (args: unknown) => phone.acted(name, args);
		return (
			{ markRead: phone.markRead, send: phone.send, set: phone.typing }[name] ??
			Object.assign(ask, { withOptimisticUpdate: () => ask })
		);
	},
	usePaginatedQuery: (_: unknown, args: unknown) => {
		refusedWhenOff("items", args);
		return args === "skip"
			? { loadMore: server.loadMore, results: [], status: "LoadingFirstPage" }
			: {
					loadMore: server.loadMore,
					results: server.items,
					status: server.status,
				};
	},
	useQueries: (
		queries: Record<
			string,
			{ args: { itemId?: string }; query: FunctionReference<"query"> }
		>
	) =>
		Object.fromEntries(
			Object.entries(queries).map(([id, { args, query }]) => {
				const name = getFunctionName(query);
				refusedWhenOff(name, args);
				return [
					id,
					name === "chat/reads:around"
						? sameAnswer(`around ${id}`, server.around[args.itemId ?? ""])
						: server.typing,
				];
			})
		),
	useQuery: (
		query: FunctionReference<"query">,
		args?: { except?: string; itemId?: string } | "skip"
	) => {
		const name = getFunctionName(query).split(":")[1] ?? "";
		refusedWhenOff(name, args);
		if (args === "skip") {
			return;
		}
		const all: Record<string, unknown> = {
			around: server.around[args?.itemId ?? ""],
			// Asked without `except`, it counts this chat too.
			badge: { unread: server.elsewhere + (args?.except ? 0 : 7) },
			get: server.own,
			status: { live: server.live, status: server.age },
			thread: {
				...THREAD,
				composer: server.composer,
				historyBeforeFlip: server.historyBeforeFlip,
				revision: server.revision,
				role: server.role,
				status: server.threadStatus,
				xolacerProfileId: server.xolacerProfileId,
				youBlocked: server.youBlocked,
			},
		};
		return sameAnswer(`${name} ${args?.except ?? args?.itemId}`, all[name]);
	},
}));
const app = vi.hoisted(() => {
	const heard = new Set<(state: string) => void>();
	return {
		AppState: {
			addEventListener: (_: string, listener: (state: string) => void) => {
				heard.add(listener);
				return { remove: () => heard.delete(listener) };
			},
			currentState: "active",
		},
		heard,
	};
});
vi.mock("react-native", () => ({
	Alert: { alert: phone.alert },
	AppState: app.AppState,
	Linking: { openURL: phone.openURL },
	Platform: {
		get OS() {
			return phone.os;
		},
	},
}));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: vi.fn() }));
vi.mock("expo-clipboard", () => ({ setStringAsync: phone.copy }));
vi.mock("expo-router/react-navigation", () => ({
	useIsFocused: () => phone.focused,
}));
vi.mock("@/lib/navigation-gate", () => ({
	useNavigationHeld: () => phone.locked,
}));
vi.mock("expo-router", () => ({
	useNavigation: () => ({
		addListener: (_event: "focus", then: () => void) => {
			phone.refocus.add(then);
			return () => phone.refocus.delete(then);
		},
		isFocused: () => phone.focused,
	}),
	useRouter: () => ({ push: phone.push }),
}));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: phone.capture }),
}));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/lib/haptics", () => ({ tap: phone.tap }));
vi.mock("@/lib/announce", () => ({
	announce: phone.announce,
	announceAfterHelp: phone.announceAfterHelp,
}));
vi.mock("@/lib/connection/use-connection", () => ({
	useCantReachXolace: () => phone.offline || phone.cantReach,
	useConnected: () => !(phone.offline || phone.cantReach),
	useReach: () => {
		if (phone.offline) {
			return "offline";
		}
		return phone.cantReach ? "cant_reach" : "reachable";
	},
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	MINUTE_MS: 60_000,
	useQueryNow: () => phone.minute,
}));
vi.mock("@/lib/keyboard/use-keyboard-shown", () => ({
	useKeyboardShown: () => false,
}));
vi.mock("@/lib/notification-tray", () => ({
	clearChatFromTray: vi.fn(),
	useConversationTray: () => undefined,
}));
vi.mock("@/lib/day-clock", () => ({ useLocalNow: () => NOW }));

vi.mock("../mounted", () => ({ CHAT_V1_MOUNTED: true }));
vi.mock("@/lib/chat-v1", () => ({ CHAT_V1: true }));

const UNTIL = /^You can't send messages until .*15/;

let useThread: typeof import("./use-thread").useThread;
let useAgeAsk: typeof import("@/lib/age-ask").useAgeAsk;
let useOutbox: typeof import("../outbox/use-outbox").useOutbox;
let useReadPoints: typeof import("../outbox/use-read-points").useReadPoints;
let followChatOwner: typeof import("../cache/chat-store").followChatOwner;

const refusal = (code: string, more = {}) => new ConvexError({ code, ...more });

/** What sends for the threads, and stays as they come and go. */
function mountHosts() {
	const hosts = renderHook(() => {
		useOutbox();
		useReadPoints();
	}, null);
	onTestFinished(hosts.unmount);
	return hosts;
}

/** Unmounted with its test: a timer left running would fire in another file's tests. */
function open() {
	mountHosts();
	const thread = renderHook((id: string) => useThread(id), "conversation");
	onTestFinished(thread.unmount);
	return thread;
}
type Thread = ReturnType<typeof open>;

function rowsOf(thread: Thread) {
	const { state } = thread.result();
	return state.phase === "ready"
		? state.rows.filter((row) => row.kind === "message")
		: [];
}
const textsOf = (thread: Thread) => rowsOf(thread).map((row) => row.text);

const send = (thread: Thread, text: string) =>
	start(() => thread.result().actions.send(text));

/** Runs what isn't waited for, and lets it render. */
const start = (run: () => unknown) =>
	act(() => {
		run();
		return Promise.resolve();
	});

/** Puts the thread's list where it is told, and says so as Legend List does. */
function listOf(thread: Thread, atEnd: boolean) {
	const heard = new Set<(atEnd: boolean) => void>();
	const state = {
		isWithinMaintainScrollAtEndThreshold: atEnd,
		listen: (_: string, listener: (atEnd: boolean) => void) => {
			heard.add(listener);
			return () => heard.delete(listener);
		},
	};
	const ref = { getState: () => ({ ...state }) };
	act(() => thread.result().actions.setList(ref as unknown as LegendListRef));
	return {
		moveTo: (end: boolean) =>
			act(() => {
				state.isWithinMaintainScrollAtEndThreshold = end;
				for (const listener of heard) {
					listener(end);
				}
			}),
		ref,
	};
}

/** Sends that wait for the server's answer, in the order they left. */
function answeredByHand() {
	const answers: Array<{
		done: (receipt: { createdAt: number }) => void;
		refuse: (error: Error) => void;
	}> = [];
	phone.send.mockImplementation(
		() =>
			new Promise((resolve, reject) => {
				answers.push({ done: resolve, refuse: reject });
			})
	);
	return answers;
}

// The next file shares this worker's modules, and would get those that hold these mocks.
afterAll(() => {
	vi.resetModules();
});

beforeEach(async () => {
	vi.resetModules();
	vi.resetAllMocks();
	vi.useFakeTimers({ now: NOW, toFake: ["Date", "performance"] });
	phone.focused = true;
	phone.refocus.clear();
	phone.locked = false;
	phone.minute = 0;
	phone.markRead.mockResolvedValue(null);
	phone.cantReach = false;
	phone.offline = false;
	app.AppState.currentState = "active";
	app.heard.clear();
	phone.os = "ios";
	phone.send.mockResolvedValue({ createdAt: message(4, true, "").createdAt });
	phone.typing.mockImplementation(async () => Date.now());
	phone.acted.mockResolvedValue(null);
	server.age = "unknown";
	server.around = {};
	server.typing = null;
	server.elsewhere = 0;
	server.historyBeforeFlip = undefined;
	server.own = { archived: false };
	server.live = true;
	server.composer = { state: "can_send" };
	server.threadStatus = "open";
	server.xolacerProfileId = undefined;
	server.youBlocked = undefined;
	server.revision = 1;
	server.role = "seeker";
	server.status = "Exhausted";
	server.items = [message(3, false, "Now is good.")];
	({ useThread } = await import("./use-thread"));
	({ useAgeAsk } = await import("@/lib/age-ask"));
	({ useOutbox } = await import("../outbox/use-outbox"));
	({ useReadPoints } = await import("../outbox/use-read-points"));
	({ followChatOwner } = await import("../cache/chat-store"));
	await followChatOwner("user_me").opened.catch(() => undefined);
	return () => vi.useRealTimers();
});

it("shows the holding screen when chat is turned off, and the thread once it is on again", () => {
	const thread = open();
	server.live = false;
	thread.rerender("conversation");
	expect(thread.result().state.phase).toBe("holding");
	server.live = true;
	thread.rerender("conversation");
	expect(textsOf(thread)).toEqual(["Now is good."]);
});

describe("over the oldest message", () => {
	const GONE = "Earlier messages aren't available";
	const above = () => saidAbove(open().result().state);

	it("says nothing in a chat that began here", () => {
		expect(above()).toBeUndefined();
	});

	it.each([
		["with a few messages", () => undefined],
		[
			"with nothing in it",
			() => {
				server.items = [];
			},
		],
		[
			"that rests",
			() => {
				server.composer = { state: "resting" };
				server.threadStatus = "resting";
			},
		],
		[
			"that has ended",
			() => {
				server.composer = { state: "ended" };
				server.threadStatus = "closed";
			},
		],
	])("says that a chat from the old chat has none before: one %s", (_, set) => {
		server.historyBeforeFlip = true;
		set();
		expect(above()).toBe(GONE);
	});

	it("waits until the oldest is loaded, and says to connect while it can't be", () => {
		server.historyBeforeFlip = true;
		server.status = "CanLoadMore";
		const thread = open();
		expect(saidAbove(thread.result().state)).toBeUndefined();
		phone.offline = true;
		thread.rerender("conversation");
		expect(saidAbove(thread.result().state)).toBe(
			"Connect to see earlier messages"
		);
		phone.offline = false;
		server.status = "Exhausted";
		thread.rerender("conversation");
		expect(saidAbove(thread.result().state)).toBe(GONE);
	});
});

describe("a message being sent", () => {
	it("shows at once, and stays one row as the server's copy takes its place", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		await send(thread, "Hi");
		expect(textsOf(thread)).toEqual(["Now is good.", "Hi"]);
		const { id } = rowsOf(thread)[1] ?? {};

		const { clientId } = phone.send.mock.calls[0]?.[0] ?? {};
		server.items = [{ ...message(4, true, "Hi"), clientId }, ...server.items];
		thread.rerender("conversation");
		expect(rowsOf(thread).map((row) => row.id)).toEqual(["item-3", id]);

		await start(() => answers[0]?.done(message(4, true, "Hi")));
		expect(rowsOf(thread).map((row) => row.id)).toEqual(["item-3", id]);
	});

	it("tells PostHog it was sent, and whether it waited for a connection", async () => {
		const thread = open();
		await send(thread, "Hi");
		phone.offline = true;
		thread.rerender("conversation");
		await send(thread, "Hi again");
		phone.offline = false;
		thread.rerender("conversation");
		mountHosts();
		await start(() => undefined);
		expect(phone.capture.mock.calls).toEqual([
			["chat_message_sent", { kind: "xolacer_chat", queued_offline: false }],
			["chat_message_sent", { kind: "xolacer_chat", queued_offline: true }],
		]);
	});
});

describe("a refused message", () => {
	const until = at(0, 23, 15);

	it.each<[string, object, string | RegExp]>([
		["restricted", { until }, UNTIL],
		["blocked", {}, "This chat has ended."],
		["a code from a later server", {}, "tap to send"],
	])("%s: stays in the thread with the reason", async (code, more, reason) => {
		phone.send.mockRejectedValue(refusal(code, more));
		if (code === "restricted") {
			server.composer = { state: code, ...more };
		}
		const thread = open();
		await send(thread, "Hi");
		expect(rowsOf(thread).at(-1)).toMatchObject({
			notSent: expect.stringMatching(reason),
			text: "Hi",
		});
	});

	it("tells PostHog why, from a fixed list, and nothing of what it said", async () => {
		phone.send
			.mockRejectedValueOnce(refusal("blocked"))
			.mockRejectedValueOnce(refusal("a code from a later server"));
		const thread = open();
		await send(thread, "one");
		await send(thread, "two");
		expect(phone.capture.mock.calls).toEqual([
			["chat_message_not_sent", { reason: "blocked" }],
			["chat_message_not_sent", { reason: "other" }],
		]);
	});

	it("keeps its place: in the order they left, above what came later", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		await start(() => {
			thread.result().actions.send("first");
			thread.result().actions.send("second");
		});
		await start(() => answers[0]?.refuse(refusal("ended")));
		await start(() => answers[1]?.refuse(refusal("ended")));
		expect(textsOf(thread)).toEqual(["Now is good.", "first", "second"]);

		server.items = [message(4, false, "You there?"), ...server.items];
		thread.rerender("conversation");
		expect(textsOf(thread)).toEqual([
			"Now is good.",
			"first",
			"second",
			"You there?",
		]);
	});

	it.each([
		["behind", -1],
		["ahead", 1],
	])("keeps its place with a phone clock a day %s", async (_, days) => {
		vi.setSystemTime(NOW.getTime() + days * 86_400_000);
		phone.send.mockRejectedValue(refusal("ended"));
		const thread = open();
		await send(thread, "Hi");
		server.items = [message(4, false, "You there?"), ...server.items];
		thread.rerender("conversation");
		expect(textsOf(thread)).toEqual(["Now is good.", "Hi", "You there?"]);
	});

	it("stays below a message that left before it and was sent", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		await start(() => {
			thread.result().actions.send("first");
			thread.result().actions.send("second");
		});
		const { clientId } = phone.send.mock.calls[0]?.[0] ?? {};
		server.items = [
			{ ...message(4, true, "first"), clientId },
			...server.items,
		];
		await start(() => answers[0]?.done(message(4, true, "Hi")));
		await start(() => answers[1]?.refuse(refusal("ended")));
		expect(textsOf(thread)).toEqual(["Now is good.", "first", "second"]);
	});

	it("stays where it was last seen, below what arrived while it was on its way", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		const arrives = (nth: number, text: string) => {
			server.items = [message(nth, false, text), ...server.items];
			thread.rerender("conversation");
		};
		await start(() => {
			thread.result().actions.send("first");
			thread.result().actions.send("second");
		});
		arrives(4, "You there?");
		const seen = ["Now is good.", "You there?", "first", "second"];
		expect(textsOf(thread)).toEqual(seen);

		await start(() => answers[0]?.refuse(refusal("ended")));
		expect(textsOf(thread)).toEqual(seen);
		await start(() => answers[1]?.refuse(refusal("ended")));
		expect(textsOf(thread)).toEqual(seen);

		arrives(5, "Hello?");
		expect(textsOf(thread)).toEqual([...seen, "Hello?"]);
	});

	it("says and tracks nothing once its account has signed out", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		await start(() => thread.result().actions.send("Hi"));
		await start(() => followChatOwner(null));
		await start(() => answers[0]?.refuse(refusal("ended")));
		expect(phone.announce).not.toHaveBeenCalled();
		expect(phone.capture).not.toHaveBeenCalled();
	});

	it("is still there when the thread is left and opened again, but not after signing out", async () => {
		phone.send.mockRejectedValue(refusal("ended"));
		const thread = open();
		await send(thread, "Hi");
		thread.unmount();
		expect(textsOf(open())).toEqual(["Now is good.", "Hi"]);

		await start(() => followChatOwner(null));
		expect(textsOf(open())).toEqual(["Now is good."]);
	});

	it("copies its text, and goes when deleted", async () => {
		phone.send.mockRejectedValue(refusal("ended"));
		const thread = open();
		await send(thread, "Hi");
		const row = rowsOf(thread).at(-1);
		await act(() => thread.result().actions.copy("Hi"));
		expect(phone.copy).toHaveBeenCalledWith("Hi");
		act(() => thread.result().actions.deleteNotSent(row?.id ?? ""));
		expect(textsOf(thread)).toEqual(["Now is good."]);
	});
});

const WHY = { reason: "threat" as const, text: "It reads as a threat." };

describe("a message being checked", () => {
	/** The thread as the server has it: one message of mine, in this state. */
	const becomes = (
		thread: Thread | undefined,
		state: "pending" | "released" | "blocked"
	) => {
		server.items = [
			{
				...message(4, true, "Hi"),
				blocked: state === "blocked" ? WHY : undefined,
				clientId: "key",
				state,
			},
			message(3, false, "Now is good."),
		];
		thread?.rerender("conversation");
		return rowsOf(thread ?? open()).at(-1);
	};

	it("is sending until the server lets it through, then ticks once", () => {
		const thread = open();
		expect(becomes(thread, "pending")).toMatchObject({ onItsWay: "sending" });
		expect(phone.tap).not.toHaveBeenCalled();
		expect(becomes(thread, "released")?.onItsWay).toBeUndefined();
		becomes(thread, "released");
		expect(phone.tap).toHaveBeenCalledOnce();
	});

	it("says what it waits for under the name while Xolace can't be reached", () => {
		const thread = open();
		const connection = () => {
			thread.rerender("conversation");
			return thread.result().state.connection;
		};
		expect(connection()).toBeUndefined();
		phone.cantReach = true;
		expect(connection()).toBe("Connecting…");
		phone.offline = true;
		expect(connection()).toBe("Waiting for network…");
	});

	it("waits to send while the phone is offline", async () => {
		answeredByHand();
		phone.offline = true;
		const thread = open();
		await start(() => thread.result().actions.send("Hi"));
		expect(rowsOf(thread).at(-1)).toMatchObject({ onItsWay: "waiting" });
		phone.offline = false;
		thread.rerender("conversation");
		expect(rowsOf(thread).at(-1)).toMatchObject({ onItsWay: "sending" });
	});

	it("says once that it was blocked, in the server's words, and doesn't tick", () => {
		const thread = open();
		becomes(thread, "pending");
		const row = becomes(thread, "blocked");
		expect(row).toMatchObject({
			blocked: { itemId: "item-4", reason: WHY.text },
			text: "Hi",
		});
		becomes(thread, "blocked");
		expect(phone.announce.mock.calls).toEqual([
			["This message wasn't sent. It reads as a threat."],
		]);
		expect(phone.tap).not.toHaveBeenCalled();
	});

	it.each([
		["blocked", 1, 0],
		["released", 0, 1],
	] as const)(
		"notices one %s before it was seen being checked",
		async (state, said, ticks) => {
			answeredByHand();
			const thread = open();
			await start(() => thread.result().actions.send("Hi"));
			const { clientId } = phone.send.mock.calls[0]?.[0] ?? {};
			server.items = [
				{
					...message(4, true, "Hi"),
					blocked: state === "blocked" ? WHY : undefined,
					clientId,
					state,
				},
				...server.items,
			];
			thread.rerender("conversation");
			// The send hasn't been answered yet, so the message is still leaving too.
			server.items = [...server.items];
			thread.rerender("conversation");
			expect(phone.announce).toHaveBeenCalledTimes(said);
			expect(phone.tap).toHaveBeenCalledTimes(ticks);
		}
	);

	it("says and ticks nothing for messages that were there when the thread opened", () => {
		becomes(undefined, "blocked");
		becomes(undefined, "released");
		expect(phone.announce).not.toHaveBeenCalled();
		expect(phone.tap).not.toHaveBeenCalled();
	});

	it("tells the server which blocked message an edited one is sent for", async () => {
		const thread = open();
		await start(() =>
			thread
				.result()
				.actions.send("Hi again", { replaces: message(4, true, "Hi").itemId })
		);
		expect(phone.send.mock.calls[0]?.[0]).toMatchObject({
			replaces: "item-4",
			text: "Hi again",
		});
	});
});

describe("a message of theirs that has just arrived", () => {
	const shows = (
		thread: Thread,
		items: TimelineItem[],
		status = "Exhausted"
	) => {
		server.items = items;
		server.status = status;
		thread.rerender("conversation");
	};
	/** The thread as it opened, then scrolled up. */
	const openAbove = () => {
		const thread = open();
		listOf(thread, false);
		return thread;
	};
	/** How many ticks were felt, and how many of theirs the pill counts. */
	const noticed = (thread: Thread) => [
		phone.tap.mock.calls.length,
		thread.result().state.unseen,
	];
	const [first, second, mine] = [
		message(4, false, "First"),
		message(5, false, "Second"),
		message(6, true, "Mine"),
	];

	it("ticks once, in a chat that was empty too", () => {
		server.items = [];
		const thread = openAbove();
		shows(thread, [first]);
		shows(thread, [first]);
		expect(noticed(thread)).toEqual([1, 1]);
		shows(thread, [second, first]);
		expect(noticed(thread)).toEqual([2, 2]);
	});

	it.each([
		["one of theirs written later", [second]],
		["yours, the only ones there as it opened", [mine]],
	])("ticks when it is let through after %s", (_, items) => {
		server.items = items;
		const thread = openAbove();
		shows(thread, [...items, first]);
		expect(noticed(thread)).toEqual([1, 1]);
	});

	it("isn't one that older pages bring, nor what was there as the thread opened", () => {
		server.items = [];
		server.status = "CanLoadMore";
		const thread = openAbove();
		shows(thread, [], "LoadingMore");
		shows(thread, [mine, second], "CanLoadMore");
		shows(thread, [mine, second], "LoadingMore");
		shows(thread, [mine, second, first]);
		expect(noticed(thread)).toEqual([0, 0]);
	});

	it("isn't one that older pages bring once the server starts its pages again", () => {
		const down = (newest: number, oldest: number) =>
			Array.from({ length: newest - oldest + 1 }, (_, index) =>
				message(newest - index, false, "Hi")
			);
		server.items = down(12, 10);
		const thread = openAbove();
		shows(thread, [], "LoadingFirstPage");
		// Many came meanwhile, more than the first page holds.
		shows(thread, down(30, 28), "CanLoadMore");
		expect(noticed(thread)).toEqual([1, 3]);
		shows(thread, down(30, 28), "LoadingMore");
		shows(thread, down(30, 20), "CanLoadMore");
		shows(thread, down(30, 20), "LoadingMore");
		shows(thread, down(30, 5));
		expect(noticed(thread)).toEqual([1, 3]);
		shows(thread, down(31, 5));
		expect(noticed(thread)).toEqual([2, 4]);
	});

	it("is only a message: not an event, a card or one of yours", () => {
		const thread = openAbove();
		const guide = card(mine, { kind: "xolacer_crisis_guide" });
		shows(thread, [
			{ ...ACCEPTED, createdAt: at(0, 21, 1) },
			guide,
			mine,
			...(server.items as TimelineItem[]),
		]);
		expect(noticed(thread)).toEqual([0, 0]);
	});

	it("is counted but not felt under another screen", () => {
		phone.focused = false;
		const thread = openAbove();
		shows(thread, [first, ...(server.items as TimelineItem[])]);
		expect(noticed(thread)).toEqual([0, 1]);
	});
});

describe("typing", () => {
	it("is told to the server every 3 seconds at most, and no sooner after a send", async () => {
		const thread = open();
		const type = () => thread.result().actions.typed();
		type();
		vi.advanceTimersByTime(2900);
		type();
		expect(phone.typing.mock.calls).toEqual([
			[{ conversationId: "conversation", typedAt: NOW.getTime() }],
		]);
		vi.advanceTimersByTime(100);
		type();
		expect(phone.typing).toHaveBeenCalledTimes(2);

		await send(thread, "Hi");
		vi.advanceTimersByTime(2900);
		type();
		expect(phone.typing).toHaveBeenCalledTimes(2);
		vi.advanceTimersByTime(100);
		type();
		expect(phone.typing).toHaveBeenCalledTimes(3);
	});

	it.each(["offline", "cantReach"] as const)(
		"isn't kept to be told once Xolace can be reached again (%s)",
		(down) => {
			phone[down] = true;
			open().result().actions.typed();
			expect(phone.typing).not.toHaveBeenCalled();
		}
	);

	it.each([
		["quick", 100],
		["slow", 2500],
		["very slow", 10_000],
	])(
		"counts as just typed on a phone with a slow clock and a %s connection, once the server has answered",
		async (_, way) => {
			const BEHIND = 3_600_000;
			const thread = open();
			/** How late the server finds what they type now: over 3 seconds isn't shown. */
			const late: number[] = [];
			phone.typing.mockImplementation(({ typedAt }) => {
				vi.advanceTimersByTime(way);
				const serverTime = Date.now() + BEHIND;
				late.push(serverTime - typedAt);
				vi.advanceTimersByTime(way);
				return Promise.resolve(serverTime);
			});
			const typeOn = async () => {
				await start(() => thread.result().actions.typed());
				vi.advanceTimersByTime(3000);
			};
			await typeOn();
			await typeOn();
			await typeOn();
			expect(late).toEqual([BEHIND + way, 0, 0]);
		}
	);

	it("learns no time from an answer that waited for a connection", async () => {
		const thread = open();
		const typeOn = async () => {
			await start(() => thread.result().actions.typed());
			vi.advanceTimersByTime(3000);
			return Date.now() - phone.typing.mock.lastCall?.[0].typedAt;
		};
		await typeOn();
		phone.typing.mockImplementationOnce(() => {
			vi.advanceTimersByTime(300_000);
			return Promise.resolve(Date.now());
		});
		await typeOn();
		expect(await typeOn()).toBe(3000);
	});

	it("shows theirs", () => {
		const thread = open();
		expect(thread.result().state.typing).toBe(false);
		server.typing = { until: 1 };
		thread.rerender("conversation");
		expect(thread.result().state.typing).toBe(true);
	});
});

describe("the number on the back button", () => {
	it("is what waits in other chats, and nothing when nothing does", () => {
		expect(open().result().state.elsewhere).toBeUndefined();
		server.elsewhere = 100;
		expect(open().result().state.elsewhere).toMatchObject({ count: "99+" });
	});
});

describe("older messages", () => {
	const page = (rows: number) => {
		server.items = Array.from({ length: rows }, (_, index) =>
			message(rows - index, false, "Hi")
		);
	};
	/** The server answers the last ask: this many rows in all, and whether that is the end. */
	const answers = (thread: Thread, rows: number, status = "CanLoadMore") => {
		server.status = "LoadingMore";
		thread.rerender("conversation");
		page(rows);
		server.status = status;
		thread.rerender("conversation");
	};

	it("are asked for again while pages come back empty, until some show", () => {
		server.status = "CanLoadMore";
		page(30);
		const thread = open();
		expect(server.loadMore).not.toHaveBeenCalled();

		act(() => thread.result().actions.loadOlder());
		expect(server.loadMore).toHaveBeenCalledTimes(1);
		answers(thread, 30);
		expect(server.loadMore).toHaveBeenCalledTimes(2);
		answers(thread, 31);
		expect(server.loadMore).toHaveBeenCalledTimes(3);
		answers(thread, 60);
		expect(server.loadMore).toHaveBeenCalledTimes(3);
	});

	it("are asked for when the first page has next to nothing in it, up to the end", () => {
		server.status = "CanLoadMore";
		page(0);
		const thread = open();
		expect(server.loadMore).toHaveBeenCalledTimes(1);
		answers(thread, 2, "Exhausted");
		expect(server.loadMore).toHaveBeenCalledTimes(1);
	});
});

describe("a reply in the thread", () => {
	const theirs = message(3, false, "Now is good.");
	const sendReply = (thread: Thread) =>
		start(() =>
			thread.result().actions.send("Great", { quoteOf: theirs.itemId })
		);
	const lastQuote = (thread: Thread) => rowsOf(thread).at(-1)?.quote;

	it("shows its original while it waits to be sent, and only as that is now", async () => {
		phone.offline = true;
		const thread = open();
		await sendReply(thread);
		expect(lastQuote(thread)).toMatchObject({
			itemId: theirs.itemId,
			text: "Now is good.",
		});
		server.items = [{ ...theirs, parts: [], removed: "deleted" }];
		thread.rerender("conversation");
		expect(lastQuote(thread)).toMatchObject({
			itemId: undefined,
			text: "Message unavailable",
		});
	});

	it("says no more of an original it can't be shown than that", () => {
		server.items = [{ ...message(4, false, "Great"), quote: null }, theirs];
		expect(lastQuote(open())).toEqual({
			itemId: undefined,
			spoken: "In reply to: Message unavailable",
			text: "Message unavailable",
		});
	});

	it("keeps the quote of a blocked reply as its edit waits in its place", async () => {
		const quote = { itemId: theirs.itemId, mine: false, text: "Now is good." };
		const refused = {
			...message(4, true, "@me"),
			blocked: { reason: "contact_details", text: "Why" },
			ordinal: undefined,
			quote,
			state: "blocked",
		};
		server.items = [refused, theirs];
		phone.offline = true;
		const thread = open();
		await start(() =>
			thread.result().actions.send("Great", { replaces: refused.itemId })
		);
		expect(rowsOf(thread).map(({ text }) => text)).toEqual([
			"Now is good.",
			"Great",
		]);
		expect(lastQuote(thread)?.text).toBe("Now is good.");
	});

	it("can be made to what the other person has or wrote, and nothing else", async () => {
		phone.send.mockRejectedValue(refusal("ended"));
		server.items = [
			{ ...message(7, true, "checked"), ordinal: undefined, state: "pending" },
			{
				...message(6, true, "blocked"),
				blocked: { reason: "threat", text: "Why" },
				ordinal: undefined,
				state: "blocked",
			},
			{ ...message(5, false, ""), parts: [], removed: "hidden" },
			message(4, true, "mine"),
			theirs,
		];
		const thread = open();
		await send(thread, "not sent");
		expect(
			rowsOf(thread).flatMap(({ canReply, text }) => (canReply ? [text] : []))
		).toEqual(["Now is good.", "mine"]);
	});
});

describe("going to what a reply quotes", () => {
	const theirs = message(30, false, "Now is good.", at(0, 21, 0));
	const OLD = message(8, false, "Do you sing?", at(-3, 9, 0));
	const BESIDE = [
		message(9, true, "I used to", at(-3, 9, 5)),
		OLD,
		message(7, false, "Hi", at(-3, 8, 0)),
	];
	const go = (thread: Thread, { itemId }: { itemId: unknown }) =>
		act(() => thread.result().actions.goTo(itemId as TimelineItem["itemId"]));
	const part = (thread: Thread) => thread.result().state.part;
	const marked = (thread: Thread) => thread.result().state.marked?.itemId;
	const unseen = (thread: Thread) => thread.result().state.unseen;
	const readThrough = () =>
		phone.markRead.mock.calls.map(([{ throughItemId }]) => throughItemId);
	const answers = (
		thread: Thread,
		itemId: string,
		page: unknown[] | null,
		more = { hasNewer: true, hasOlder: true }
	) => {
		server.around = {
			...server.around,
			[itemId]: page && { ...more, page },
		};
		thread.rerender("conversation");
	};
	const comes = (thread: Thread, ...items: unknown[]) => {
		server.items = [...items, ...server.items];
		thread.rerender("conversation");
	};
	/** A thread at its newest, and then at a message from days ago. */
	const upThere = () => {
		server.items = [theirs];
		const thread = open();
		listOf(thread, true);
		go(thread, OLD);
		answers(thread, "item-8", BESIDE);
		return { list: listOf(thread, false), thread };
	};

	it("takes a message out of the field when it is deleted elsewhere, up there too", () => {
		const { thread } = upThere();
		const [mine, ...others] = BESIDE;
		const itemId = "item-9" as TimelineItem["itemId"];
		act(() =>
			thread
				.result()
				.actions.changeDraft((draft) =>
					startEdit(draft, { itemId, text: "I used to", theyHaveIt: true })
				)
		);
		expect(thread.result().state.editing).toBe(itemId);
		answers(thread, "item-8", [
			{ ...mine, parts: [], removed: "deleted" },
			...others,
		]);
		expect(thread.result().state.editing).toBeUndefined();
	});

	it("marks one that is loaded, also offline", () => {
		phone.offline = true;
		const thread = open();
		const before = part(thread);
		go(thread, { itemId: "item-3" });
		expect(marked(thread)).toBe("item-3");
		expect(part(thread)).toEqual(before);
		expect(phone.toast).not.toHaveBeenCalled();
	});

	it("asks for one that isn't, and stays at the newest until it is here", () => {
		const thread = open();
		const before = part(thread).id;
		go(thread, OLD);
		expect(textsOf(thread)).toEqual(["Now is good."]);
		expect(thread.result().state.finding).toBe("item-8");
		answers(thread, "item-8", BESIDE);
		expect(textsOf(thread)).toEqual(["Hi", "Do you sing?", "I used to"]);
		expect(part(thread)).toMatchObject({ away: true, startAt: "item-8" });
		expect(part(thread).id).not.toBe(before);
		expect(marked(thread)).toBe("item-8");
		expect(thread.result().state.finding).toBeUndefined();
		// The last of yours up there isn't your last.
		expect(rowsOf(thread).map(({ receipt }) => receipt)).toEqual([
			undefined,
			undefined,
			undefined,
		]);
	});

	it("says so without a connection, and when it is lost on the way", () => {
		phone.offline = true;
		const thread = open();
		go(thread, OLD);
		expect(phone.toast.mock.calls).toEqual([["Needs a connection"]]);
		phone.offline = false;
		thread.rerender("conversation");
		expect(thread.result().state.finding).toBeUndefined();
		go(thread, OLD);
		phone.cantReach = true;
		thread.rerender("conversation");
		expect(phone.toast).toHaveBeenCalledTimes(2);
		phone.cantReach = false;
		answers(thread, "item-8", BESIDE);
		expect(textsOf(thread)).toEqual(["Now is good."]);
	});

	it("says so when it is gone by then", () => {
		const thread = open();
		go(thread, OLD);
		answers(thread, "item-8", null);
		expect(phone.toast.mock.calls).toEqual([["Message unavailable"]]);
		expect(textsOf(thread)).toEqual(["Now is good."]);
		expect(thread.result().state.finding).toBeUndefined();
	});

	it("reads nothing that comes meanwhile, until they are back at the newest", () => {
		const { list, thread } = upThere();
		comes(thread, message(31, false, "You there?", at(0, 21, 1)));
		// The end of what is on screen isn't the end of the chat.
		list.moveTo(true);
		expect(unseen(thread)).toBe(1);
		expect(readThrough()).toEqual(["item-30"]);
		expect(textsOf(thread)).not.toContain("You there?");

		act(() => thread.result().actions.toNewest());
		expect(textsOf(thread)).toEqual(["Now is good.", "You there?"]);
		expect(part(thread)).toMatchObject({ away: false, startAt: undefined });
		listOf(thread, true);
		expect(unseen(thread)).toBe(0);
		expect(readThrough()).toEqual(["item-30", "item-31"]);
	});

	it("goes back to the newest for a message they send", async () => {
		const { thread } = upThere();
		answeredByHand();
		await send(thread, "Still do");
		expect(textsOf(thread)).toEqual(["Now is good.", "Still do"]);
		expect(part(thread).away).toBe(false);
	});

	it("keeps what is on screen as it asks for more, down to the newest", () => {
		const { list, thread } = upThere();
		const { id } = part(thread);
		const before = textsOf(thread);
		act(() => thread.result().actions.loadNewer());
		expect(textsOf(thread)).toEqual(before);
		answers(thread, "item-9", [theirs, ...BESIDE], {
			hasNewer: false,
			hasOlder: true,
		});
		expect(textsOf(thread)).toEqual([...before, "Now is good."]);
		expect(part(thread)).toMatchObject({ away: true, id });
		list.moveTo(true);
		expect(part(thread)).toMatchObject({ away: false, id });
		comes(thread, message(31, false, "You there?", at(0, 21, 1)));
		expect(readThrough()).toEqual(["item-30", "item-31"]);
	});

	it("keeps what it had as more comes, for them to have scrolled back to meanwhile", () => {
		const { thread } = upThere();
		const before = textsOf(thread);
		act(() => thread.result().actions.loadOlder());
		// The page around the oldest of those, too far up to reach the newest of them.
		answers(thread, "item-7", [
			...BESIDE.slice(2),
			message(6, true, "Hello", at(-3, 7, 0)),
		]);
		expect(textsOf(thread)).toEqual(["Hello", ...before]);
		act(() => thread.result().actions.loadNewer());
		answers(thread, "item-9", [
			message(10, false, "And now?", at(-3, 9, 10)),
			...BESIDE.slice(0, 1),
		]);
		expect(textsOf(thread)).toEqual([...before, "And now?"]);
	});

	it("reads nothing as they leave the end of an old part for a loaded one", () => {
		const { list, thread } = upThere();
		comes(thread, message(31, false, "You there?", at(0, 21, 1)));
		list.moveTo(true);
		go(thread, theirs);
		expect(part(thread).away).toBe(false);
		expect(unseen(thread)).toBe(1);
		expect(readThrough()).toEqual(["item-30"]);
		listOf(thread, false).moveTo(true);
		expect(unseen(thread)).toBe(0);
		expect(readThrough()).toEqual(["item-30", "item-31"]);
	});

	it("doesn't read one that comes before the list at a loaded one is there", () => {
		const { thread } = upThere();
		go(thread, theirs);
		comes(thread, message(31, false, "You there?", at(0, 21, 1)));
		expect(unseen(thread)).toBe(1);
		expect(readThrough()).toEqual(["item-30"]);
		listOf(thread, true);
		expect(unseen(thread)).toBe(0);
		expect(readThrough()).toEqual(["item-30", "item-31"]);
	});

	it("goes on down past a help card of theirs, which nothing can be asked for around", () => {
		server.items = [theirs];
		const thread = open();
		listOf(thread, true);
		go(thread, OLD);
		const help = card(
			BESIDE[0],
			{ kind: "crisis_resources", resources: [] },
			at(-3, 9, 6)
		);
		answers(thread, "item-8", [help, ...BESIDE]);
		// The server's answer for a card, also to whom it is for.
		answers(thread, help.itemId, null);
		act(() => thread.result().actions.loadNewer());
		thread.rerender("conversation");
		expect(part(thread).away).toBe(true);
		answers(thread, "item-9", [theirs, help, ...BESIDE]);
		expect(textsOf(thread)).toContain("Now is good.");
		expect(part(thread).away).toBe(true);
	});

	it("goes from up there to a loaded one without a connection", () => {
		const { thread } = upThere();
		phone.offline = true;
		thread.rerender("conversation");
		go(thread, theirs);
		expect(textsOf(thread)).toEqual(["Now is good."]);
		expect(part(thread)).toMatchObject({ away: false, startAt: "item-30" });
		expect(marked(thread)).toBe("item-30");
	});
});

describe("the composer", () => {
	const closedFor = (composer: object) => {
		server.composer = composer;
		const { state } = open().result();
		return state.phase === "ready" ? state.closed : null;
	};

	it("is open, or says in the server's words why it isn't", () => {
		expect(closedFor({ state: "can_send" })).toBeUndefined();
		expect(
			closedFor({ state: "a later state", text: "This chat is full." })
		).toEqual({ text: "This chat is full." });
	});

	it("says until when a restriction runs, on this phone's clock", () => {
		expect(
			closedFor({ state: "restricted", text: "Not now.", until: at(0, 23, 15) })
		).toMatchObject({ title: expect.stringMatching(UNTIL) });
	});
});

describe("a chat that rests or ends while they have it open", () => {
	const RESTING = { state: "resting" };
	const FULL = { code: "xolacer_full", message: "They're full." };
	const closedIn = (thread: Thread) => {
		const { state } = thread.result();
		return state.phase === "ready" ? state.closed : undefined;
	};
	const change = (thread: Thread, composer: object) => {
		server.composer = composer;
		thread.rerender("conversation");
	};
	const openResting = () => {
		server.composer = RESTING;
		return open();
	};
	const pickUp = (thread: Thread) =>
		start(() => thread.result().actions.pickUp());
	const refuse = (data: object) =>
		phone.acted.mockRejectedValueOnce(
			new ConvexError(data as { code: string })
		);
	const choose = (thread: Thread, what: "archive" | "block" | "end" | "rest") =>
		start(() => thread.result().actions.act(what));
	/** Taps the button of the question they were asked last. */
	const answer = (text: string) =>
		start(() =>
			phone.alert.mock.lastCall?.[2]
				.find((button: { text: string }) => button.text === text)
				?.onPress?.()
		);

	it("is picked back up once, by the person who tapped", async () => {
		let done: (value: null) => void = () => undefined;
		phone.acted.mockReturnValueOnce(
			new Promise((resolve) => {
				done = resolve;
			})
		);
		const thread = openResting();
		await start(() => {
			thread.result().actions.pickUp();
			thread.result().actions.pickUp();
		});
		expect(thread.result().state.pickingUp).toBe(true);
		expect(phone.acted.mock.calls).toEqual([
			[
				"pickBackUp",
				{ clerkUserId: "user_me", conversationId: "conversation" },
			],
		]);
		await start(() => done(null));
		expect(thread.result().state.pickingUp).toBe(false);
		await pickUp(thread);
		expect(phone.acted).toHaveBeenCalledTimes(2);
	});

	it("shows and says why not, in the server's words, until that is over", async () => {
		const thread = openResting();
		refuse(FULL);
		await pickUp(thread);
		expect(closedIn(thread)).toEqual({
			canPickUp: true,
			text: "They're full.",
			title: "You can't pick this up yet",
		});
		expect(phone.announce).toHaveBeenLastCalledWith(
			"You can't pick this up yet. They're full."
		);
		expect(phone.toast).not.toHaveBeenCalled();
		// The other one picked it up, and it rested again.
		change(thread, { state: "can_send" });
		change(thread, RESTING);
		expect(closedIn(thread)?.title).toBe("This chat is resting");
	});

	it("says it in the note alone once they are on another screen", async () => {
		const thread = openResting();
		phone.focused = false;
		refuse(FULL);
		await pickUp(thread);
		expect(closedIn(thread)?.text).toBe("They're full.");
		phone.acted.mockRejectedValueOnce(new Error("lost"));
		await pickUp(thread);
		expect(phone.announce).not.toHaveBeenCalled();
		expect(phone.toast).not.toHaveBeenCalled();
	});

	const NEEDS_AGE = {
		canPickUp: true,
		text: "Add your date of birth to pick this back up.",
		title: "You can't pick this up yet",
	};
	const asked = () => useAgeAsk.getState().ask;

	it("says that chats are for adults to someone who isn't one, and asks nothing", async () => {
		const thread = openResting();
		refuse({ code: "age_restricted", status: "13_17" });
		await pickUp(thread);
		expect(closedIn(thread)?.text).toContain("18 and over");
		expect(asked()).toBeNull();
	});

	it("asks when they were born, if it doesn't know, and says so if they don't tell", async () => {
		const thread = openResting();
		refuse({ code: "age_required" });
		await pickUp(thread);
		expect(asked()).toMatchObject({
			error: { data: { code: "age_required" } },
			surface: "xolacer_chat",
		});
		expect(closedIn(thread)).toEqual(NEEDS_AGE);
		// The sheet speaks for itself.
		expect(phone.announce).not.toHaveBeenCalled();
		expect(phone.toast).not.toHaveBeenCalled();
	});

	it("picks it up once they told it that they are an adult", async () => {
		const thread = openResting();
		refuse({ code: "age_required" });
		await pickUp(thread);
		server.age = "adult";
		await start(() => asked()?.retry());
		expect(phone.acted.mock.calls.map(([name]) => name)).toEqual([
			"pickBackUp",
			"pickBackUp",
		]);
		expect(closedIn(thread)?.title).toBe("This chat is resting");
	});

	it("says why not when the birth date sheet was still leaving", async () => {
		const thread = openResting();
		refuse({ code: "age_required" });
		await pickUp(thread);
		server.age = "adult";
		phone.focused = false;
		refuse(FULL);
		await start(() => asked()?.retry());
		phone.focused = true;
		await start(() => {
			for (const then of phone.refocus) {
				then();
			}
		});
		expect(phone.announce).toHaveBeenLastCalledWith(
			"You can't pick this up yet. They're full."
		);
	});

	it.each(["13_17", "under_13"])(
		"asks for no birth date from someone who just gave one (%s)",
		async (age) => {
			const thread = openResting();
			refuse({ code: "age_required" });
			await pickUp(thread);
			server.age = age;
			thread.rerender("conversation");
			expect(closedIn(thread)?.text).toContain("18 and over");
		}
	);

	it("doesn't ask over another screen", async () => {
		const thread = openResting();
		phone.focused = false;
		refuse({ code: "age_required" });
		await pickUp(thread);
		expect(asked()).toBeNull();
		expect(closedIn(thread)).toEqual(NEEDS_AGE);
	});

	it("drops the last reason once a try goes through", async () => {
		const thread = openResting();
		refuse(FULL);
		await pickUp(thread);
		await pickUp(thread);
		expect(closedIn(thread)?.title).toBe("This chat is resting");
	});

	it("asks nothing without a connection, and says what is missing", async () => {
		const thread = openResting();
		phone.cantReach = true;
		thread.rerender("conversation");
		await pickUp(thread);
		expect(phone.acted).not.toHaveBeenCalled();
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
	});

	it("says so when it failed for no reason of the server's", async () => {
		const thread = openResting();
		phone.acted.mockRejectedValueOnce(new Error("lost"));
		await pickUp(thread);
		expect(phone.toast).toHaveBeenCalledWith(
			"You can't pick this up yet",
			expect.objectContaining({
				description: "Check your connection and try again.",
			})
		);
		expect(closedIn(thread)?.title).toBe("This chat is resting");
	});

	it("tells a screen reader as the field goes and comes back, not as they open it", () => {
		const thread = open();
		expect(phone.announce).not.toHaveBeenCalled();
		change(thread, RESTING);
		change(thread, { state: "can_send" });
		change(thread, { state: "ended" });
		expect(phone.announce.mock.calls.map(([text]) => text)).toEqual([
			"This chat is resting",
			"You can write here again",
			"This chat has ended",
		]);
	});

	it("tells them once of a restriction, and again only as it is over or another comes", () => {
		const until = at(0, 23, 15);
		const thread = open();
		change(thread, { state: "restricted", until });
		change(thread, { state: "restricted", text: "Not now.", until });
		change(thread, { state: "restricted", until: until + 86_400_000 });
		change(thread, { state: "locked" });
		change(thread, { state: "can_send" });
		const heard = phone.announce.mock.calls.map(([text]) => text);
		expect(heard).toHaveLength(4);
		expect(heard[0]).toMatch(UNTIL);
		expect(heard[1]).toMatch(UNTIL);
		expect(heard[1]).not.toBe(heard[0]);
		expect(heard.slice(2)).toEqual([
			"Xolace has stopped messages in this chat",
			"You can write here again",
		]);
	});

	it("opens again by itself offline, once a restriction has run out", () => {
		// The minute is always 0 here.
		const thread = open();
		change(thread, { state: "restricted", until: 0 });
		// The server's word, while it has one.
		expect(closedIn(thread)).toBeDefined();
		phone.offline = true;
		thread.rerender("conversation");
		expect(closedIn(thread)).toBeUndefined();
		change(thread, { state: "restricted", until: 1 });
		expect(closedIn(thread)).toBeDefined();
		change(thread, { state: "locked" });
		expect(closedIn(thread)).toBeDefined();
	});

	it("stays open as the phone comes back, until the server has answered anew", () => {
		const thread = open();
		change(thread, { state: "restricted", until: 0 });
		phone.offline = true;
		thread.rerender("conversation");
		phone.announce.mockClear();
		// Connected, with the answer from before still there.
		phone.offline = false;
		thread.rerender("conversation");
		expect(closedIn(thread)).toBeUndefined();
		change(thread, { state: "can_send" });
		expect(closedIn(thread)).toBeUndefined();
		expect(phone.announce).not.toHaveBeenCalled();
	});

	it("goes by the server again once it has answered, whatever the phone's clock said", () => {
		const thread = open();
		change(thread, { state: "restricted", until: 0 });
		phone.offline = true;
		thread.rerender("conversation");
		phone.offline = false;
		thread.rerender("conversation");
		expect(closedIn(thread)).toBeUndefined();
		server.revision += 1;
		thread.rerender("conversation");
		expect(closedIn(thread)?.title).toBeDefined();
	});

	it("is still resting offline, once a restriction in it has run out", () => {
		server.threadStatus = "resting";
		const thread = open();
		change(thread, { state: "restricted", until: 0 });
		expect(closedIn(thread)?.stops).toBeDefined();
		phone.offline = true;
		thread.rerender("conversation");
		expect(closedIn(thread)).toMatchObject({
			canPickUp: true,
			title: "This chat is resting",
		});
	});

	it("says nothing of a restriction in a chat that has ended already", () => {
		server.threadStatus = "closed";
		server.composer = { state: "ended" };
		const thread = open();
		change(thread, { state: "restricted", until: at(0, 23, 15) });
		expect(closedIn(thread)?.title).toBe("This chat has ended");
		expect(phone.announce).not.toHaveBeenCalled();
	});

	it("asks of a chat that has ended as one, whatever else stops them", async () => {
		server.threadStatus = "closed";
		server.role = "xolacer";
		server.composer = { state: "restricted", until: at(0, 23, 15) };
		await choose(open(), "block");
		const [, body] = phone.alert.mock.lastCall ?? [];
		expect(body).toContain("This is for good, and you can't start another");
		expect(body).not.toContain("End this chat");
	});

	it.each([
		["locked", { state: "locked" }],
		["restricted", { state: "restricted", until: at(0, 23, 15) }],
	])("keeps what they were writing while %s", async (_, stopped) => {
		const thread = open();
		await start(() =>
			thread
				.result()
				.actions.changeDraft((draft) => ({ ...draft, own: "I was going to" }))
		);
		change(thread, stopped);
		expect(closedIn(thread)).toBeDefined();
		change(thread, { state: "can_send" });
		expect(closedIn(thread)).toBeUndefined();
		expect(thread.result().actions.draft().own).toBe("I was going to");
	});

	it("keeps what they were writing", async () => {
		const thread = open();
		await start(() =>
			thread
				.result()
				.actions.changeDraft((draft) => ({ ...draft, own: "I was going to" }))
		);
		change(thread, RESTING);
		change(thread, { state: "can_send" });
		expect(thread.result().actions.draft().own).toBe("I was going to");
	});

	it("is nobody's to pick up once they have signed out, and says nothing after", async () => {
		const thread = openResting();
		let fail: (error: Error) => void = () => undefined;
		phone.acted.mockReturnValueOnce(
			new Promise((_, reject) => {
				fail = reject;
			})
		);
		await pickUp(thread);
		await start(() => followChatOwner(null));
		await start(() => fail(new ConvexError(FULL)));
		expect(phone.announce).not.toHaveBeenCalled();
		await pickUp(thread);
		expect(phone.acted).toHaveBeenCalledTimes(1);
	});

	it("gives its Xolacer Rest and End in the menu, and no one else", () => {
		expect(open().result().state.own?.stops).toEqual([]);
		server.role = "xolacer";
		expect(open().result().state.own?.stops).toEqual(["rest", "end"]);
	});

	it("doesn't blame the connection when the server says no to resting", async () => {
		const thread = open();
		refuse({ code: "ended" });
		await choose(thread, "rest");
		expect(phone.toast.mock.lastCall?.[1].description).toBeUndefined();
		phone.acted.mockRejectedValueOnce(new Error("lost"));
		await choose(thread, "rest");
		expect(phone.toast.mock.lastCall?.[1].description).toBe(
			"Check your connection and try again."
		);
	});

	it("rests without asking, and ends only after they say so", async () => {
		const thread = open();
		await choose(thread, "rest");
		expect(phone.alert).not.toHaveBeenCalled();
		expect(phone.acted.mock.calls.map(([name]) => name)).toEqual(["rest"]);
		await choose(thread, "end");
		expect(phone.acted).toHaveBeenCalledTimes(1);
		const [title, body] = phone.alert.mock.lastCall ?? [];
		expect(title).toBe("End this chat?");
		expect(body).toBe(
			"It ends for both of you, for good. River will see that it has ended. You can both still read it."
		);
		await answer("Cancel");
		expect(phone.acted).toHaveBeenCalledTimes(1);
		await answer("End chat");
		expect(phone.acted).toHaveBeenLastCalledWith("end", {
			clerkUserId: "user_me",
			conversationId: "conversation",
		});
	});

	it("ends nothing without a connection, before or after the question", async () => {
		const thread = open();
		await choose(thread, "end");
		phone.cantReach = true;
		thread.rerender("conversation");
		await answer("End chat");
		await choose(thread, "end");
		expect(phone.acted).not.toHaveBeenCalled();
		expect(phone.alert).toHaveBeenCalledTimes(1);
		expect(phone.toast).toHaveBeenCalledTimes(2);
	});

	it("blocks only after they say so, for the person who was asked", async () => {
		const thread = open();
		expect(thread.result().state.own?.canBlock).toBe(true);
		await choose(thread, "block");
		expect(phone.acted).not.toHaveBeenCalled();
		await answer("Cancel");
		expect(phone.acted).not.toHaveBeenCalled();
		await answer("Block");
		expect(phone.acted.mock.calls).toEqual([
			["block", { clerkUserId: "user_me", conversationId: "conversation" }],
		]);
	});

	it.each([
		[
			"seeker",
			"open",
			"The chat ends for good, and you can't start another. You can still read it, but River can't. River isn't told you blocked them.",
		],
		[
			"xolacer",
			"open",
			"The chat ends for good, and you can't start another. You can both still read it. River isn't told you blocked them. If you only want to finish, choose \"End this chat\".",
		],
		[
			"seeker",
			"closed",
			"This is for good, and you can't start another chat. You can still read this one, but River can't. River isn't told you blocked them.",
		],
		[
			"xolacer",
			"closed",
			"This is for good, and you can't start another chat. You can both still read this one. River isn't told you blocked them.",
		],
	] as const)(
		"says to a %s, in a chat that is %s, what a block does",
		async (role, status, says) => {
			server.role = role;
			server.threadStatus = status;
			if (status === "closed") {
				server.composer = { state: "ended" };
			}
			const thread = open();
			await choose(thread, "block");
			expect(phone.alert.mock.lastCall?.slice(0, 2)).toEqual([
				"Block River?",
				says,
			]);
		}
	);

	it("blocks once, however often they tap, and can again when it failed", async () => {
		let fail: (error: Error) => void = () => undefined;
		phone.acted.mockReturnValueOnce(
			new Promise((_, reject) => {
				fail = reject;
			})
		);
		const thread = open();
		await choose(thread, "block");
		await answer("Block");
		await answer("Block");
		await choose(thread, "block");
		expect(phone.alert).toHaveBeenCalledTimes(1);
		expect(phone.acted).toHaveBeenCalledTimes(1);
		await start(() => fail(new Error("lost")));
		expect(phone.toast.mock.lastCall?.[1].description).toBe(
			"Check your connection and try again."
		);
		await choose(thread, "block");
		await answer("Block");
		expect(phone.acted).toHaveBeenCalledTimes(2);
	});

	it("blocks nobody without a connection, before or after the question", async () => {
		const thread = open();
		await choose(thread, "block");
		phone.cantReach = true;
		thread.rerender("conversation");
		await answer("Block");
		await choose(thread, "block");
		expect(phone.acted).not.toHaveBeenCalled();
		expect(phone.alert).toHaveBeenCalledTimes(1);
	});

	it("shows and says that they blocked them, also where it had ended before", () => {
		const thread = open();
		change(thread, { state: "ended" });
		server.youBlocked = true;
		thread.rerender("conversation");
		expect(closedIn(thread)?.title).toBe("You blocked River");
		expect(thread.result().state.own?.canBlock).toBe(false);
		expect(phone.announce.mock.calls.map(([text]) => text)).toEqual([
			"This chat has ended",
			"You blocked River",
		]);
	});
});

describe("the line under an ended chat's title", () => {
	const READ_ON = "You can still read it.";
	/** What it says each time this opens, or changes: empty once it is left out. */
	const lineOf = (thread: Thread) => {
		const { state } = thread.result();
		return state.phase === "ready" ? state.closed?.text : state.phase;
	};
	const again = (thread: Thread) => {
		thread.rerender("conversation");
		return lineOf(thread);
	};

	beforeEach(() => {
		server.composer = { state: "ended" };
		server.threadStatus = "closed";
		server.revision = 5;
	});

	it("stays where there are messages, also one that was deleted", () => {
		expect(lineOf(open())).toBe(READ_ON);
		server.items = [{ ...message(2, false, ""), removed: "deleted" }, ACCEPTED];
		expect(lineOf(open())).toBe(READ_ON);
	});

	it.each([undefined, true] as const)(
		"goes where nobody wrote any, whoever ended it (blocked it: %s)",
		(youBlocked) => {
			server.youBlocked = youBlocked;
			server.items = FIRST_VIEW;
			const thread = open();
			expect(lineOf(thread)).toBe("");
			expect(thread.result().state).toMatchObject({
				closed: {
					title: youBlocked ? "You blocked River" : "This chat has ended",
				},
			});
		}
	);

	it("is another where a chat with nothing in it rests, and stays", () => {
		server.composer = { state: "resting" };
		server.threadStatus = "resting";
		server.items = FIRST_VIEW;
		expect(lineOf(open())).toBe("Either of you can pick it back up.");
	});

	it("stays where one of theirs that wasn't sent still shows", async () => {
		server.items = [ACCEPTED];
		server.composer = { state: "can_send" };
		const thread = open();
		phone.send.mockRejectedValue(refusal("ended"));
		await send(thread, "One more thing");
		server.composer = { state: "ended" };
		expect(again(thread)).toBe(READ_ON);
	});

	it("stays until all of the chat is there", () => {
		server.items = [ACCEPTED];
		server.status = "CanLoadMore";
		const thread = open();
		expect(lineOf(thread)).toBe(READ_ON);
		server.status = "Exhausted";
		expect(again(thread)).toBe("");
	});

	/** Opened again, from this phone's copy, until the server's messages come. */
	const reopened = () => {
		open().unmount();
		server.status = "LoadingFirstPage";
		return open();
	};

	it("doesn't come and go as an empty chat opens again, or offline", () => {
		server.items = [ACCEPTED];
		const thread = reopened();
		expect(lineOf(thread)).toBe("");
		phone.offline = true;
		expect(again(thread)).toBe("");
		phone.offline = false;
		server.status = "Exhausted";
		expect(again(thread)).toBe("");
	});

	it("doesn't go for a moment where the phone's copy is from before the first message", () => {
		server.composer = { state: "can_send" };
		server.items = [ACCEPTED];
		open().unmount();
		server.composer = { state: "ended" };
		server.items = [message(3, false, "Now is good."), ACCEPTED];
		server.revision = 8;
		server.status = "LoadingFirstPage";
		const thread = open();
		expect(lineOf(thread)).toBe(READ_ON);
		server.status = "Exhausted";
		expect(again(thread)).toBe(READ_ON);
	});
});

describe("a line on a crisis card", () => {
	const HELPLINE = { how: "call", number: "0800-678-678" } as const;
	const TEXT_LINE = { how: "text", number: "741741", word: "HOME" } as const;

	it.each([
		["ios", HELPLINE, "tel:0800-678-678"],
		["ios", TEXT_LINE, "sms:741741&body=HOME"],
		["android", TEXT_LINE, "sms:741741?body=HOME"],
		["ios", { ...TEXT_LINE, word: undefined }, "sms:741741"],
	] as const)("on %s, is opened by the phone", async (os, reach, url) => {
		phone.os = os;
		const thread = open();
		await start(() => thread.result().actions.reach(reach));
		expect(phone.openURL).toHaveBeenCalledWith(url);
		expect(phone.toast).not.toHaveBeenCalled();
	});

	it.each([
		[HELPLINE, "This phone can't make calls."],
		[TEXT_LINE, "This phone can't send texts."],
	])("says so on a phone that can't", async (reach, said) => {
		phone.openURL.mockRejectedValue(new Error("No activity can take it"));
		const thread = open();
		await start(() => thread.result().actions.reach(reach));
		expect(phone.toast).toHaveBeenCalledWith(said);
	});
});

describe("a card from Xolace, to a screen reader", () => {
	const SAID = "Xolace added a card to this chat. River can't see it.";
	const mine = message(4, true, "Hi", at(0, 21));
	const theirs = message(3, false, "Now is good.", at(0, 20));
	const resources = (beside = mine, minute = 1) =>
		card(
			beside,
			{ kind: "crisis_resources", resources: [] },
			at(0, 21, minute)
		);
	const shows = (thread: Thread, items: TimelineItem[]) => {
		server.items = items;
		thread.rerender("conversation");
	};

	it("is said once when it comes, after what's being read, and never names the crisis", () => {
		server.items = [mine, theirs];
		const thread = open();
		shows(thread, [resources(), mine, theirs]);
		shows(thread, [message(5, false, "Ok"), resources(), mine, theirs]);
		expect(phone.announce.mock.calls).toEqual([[SAID, { queue: true }]]);
	});

	it("is said after the block of the message it is about", () => {
		server.items = [theirs];
		const thread = open();
		const clientId = "key";
		const pending = { ...mine, clientId, state: "pending" as const };
		shows(thread, [pending, theirs]);
		shows(thread, [resources(), pending, theirs]);
		expect(phone.announce).not.toHaveBeenCalled();
		const blocked = { ...pending, blocked: WHY, state: "blocked" as const };
		shows(thread, [resources(), blocked, theirs]);
		expect(phone.announce.mock.calls).toEqual([
			["This message wasn't sent. It reads as a threat."],
			[SAID, { queue: true }],
		]);
	});

	it("isn't said again when it came late, beside a message older than the newest", () => {
		const items = [
			message(5, false, "Ok", at(0, 21, 1)),
			resources(mine, 17),
			mine,
		];
		server.items = items;
		const thread = open();
		shows(thread, [message(6, false, "Still here", at(0, 21, 20)), ...items]);
		expect(phone.announce).not.toHaveBeenCalled();
	});

	it("is said when it comes late, beside a message older than the newest", () => {
		const reply = message(5, false, "Ok", at(0, 21, 1));
		server.items = [reply, mine];
		shows(open(), [reply, resources(mine, 17), mine]);
		expect(phone.announce.mock.calls).toEqual([[SAID, { queue: true }]]);
	});

	it("is said when it comes in one update with the first message of a chat", () => {
		server.items = [];
		shows(open(), [resources(), mine]);
		expect(phone.announce.mock.calls).toEqual([[SAID, { queue: true }]]);
	});

	it("isn't said when older messages bring it, beside one written as the oldest there was", () => {
		server.items = [mine];
		const thread = open();
		server.status = "LoadingMore";
		shows(thread, [mine]);
		server.status = "Exhausted";
		const older = { ...theirs, createdAt: mine.createdAt };
		shows(thread, [mine, resources(older, 17), older]);
		expect(phone.announce).not.toHaveBeenCalled();
	});

	it("isn't said when it was there as the chat opened, or came with older messages", () => {
		server.items = [mine];
		server.status = "CanLoadMore";
		const thread = open();
		server.status = "LoadingMore";
		shows(thread, [mine]);
		server.status = "Exhausted";
		shows(thread, [mine, resources(theirs, 17), theirs]);
		expect(phone.announce).not.toHaveBeenCalled();
		thread.unmount();
		server.items = [resources(), mine];
		open();
		expect(phone.announce).not.toHaveBeenCalled();
	});
});

describe("reading", () => {
	const readThrough = () =>
		phone.markRead.mock.calls.map(([{ throughItemId }]) => throughItemId);
	const appBecomes = (state: string) =>
		act(() => {
			app.AppState.currentState = state;
			for (const listener of app.heard) {
				listener(state);
			}
		});

	it("marks the thread read as it opens, and again for what arrives while it is in front", () => {
		const thread = open();
		expect(phone.markRead.mock.calls).toEqual([
			[
				{
					clerkUserId: "user_me",
					conversationId: "conversation",
					queued: false,
					throughItemId: "item-3",
				},
			],
		]);

		thread.rerender("conversation");
		server.items = [message(4, true, "Hi"), ...server.items];
		thread.rerender("conversation");
		expect(readThrough()).toEqual(["item-3"]);

		server.items = [message(5, false, "Hello"), ...server.items];
		thread.rerender("conversation");
		expect(readThrough()).toEqual(["item-3", "item-5"]);
	});

	it("says so again for a card that comes in front of them, which has marked the chat", () => {
		const thread = open();
		const [beside] = server.items as TimelineItem[];
		const warning = card(
			beside as TimelineItem,
			{ canGoOn: true, kind: "warning" },
			NOW.getTime()
		);
		server.items = [warning, ...server.items];
		thread.rerender("conversation");
		expect(readThrough()).toEqual(["item-3", "item-3"]);
		thread.rerender("conversation");
		expect(readThrough()).toHaveLength(2);
	});

	it("leaves a card that comes while they read further up, until they are down at it", () => {
		const thread = open();
		const list = listOf(thread, false);
		const [beside] = server.items as TimelineItem[];
		const warning = card(
			beside as TimelineItem,
			{ canGoOn: true, kind: "warning" },
			NOW.getTime()
		);
		server.items = [warning, ...server.items];
		thread.rerender("conversation");
		expect(readThrough()).toEqual(["item-3"]);
		list.moveTo(true);
		expect(readThrough()).toEqual(["item-3", "item-3"]);
	});

	it("isn't said again for an older card that a page further up brings", () => {
		const [first] = server.items as TimelineItem[];
		const about = (createdAt: number, itemId: string) => ({
			...card(
				first as TimelineItem,
				{ canGoOn: true, kind: "warning" },
				createdAt
			),
			itemId,
		});
		server.items = [about(NOW.getTime(), "new"), ...server.items];
		const thread = open();
		expect(readThrough()).toEqual(["item-3"]);
		server.items = [...server.items, about(NOW.getTime() - 1, "old")];
		thread.rerender("conversation");
		expect(readThrough()).toEqual(["item-3"]);
	});

	it("reads through the last one released, which need not be the last one written", () => {
		server.items = [
			{ ...message(5, false, "Second"), ordinal: 4 },
			{ ...message(4, false, "First, and checked for longer"), ordinal: 5 },
		];
		open();
		expect(readThrough()).toEqual(["item-4"]);
	});

	it("reads a thread with nothing of theirs in it, which may have been marked unread", () => {
		server.items = [message(3, true, "Hi")];
		open();
		expect(readThrough()).toEqual(["item-3"]);
	});

	it("marks nothing that no one could have seen, until the thread is in front again", () => {
		phone.focused = false;
		const thread = open();
		phone.focused = true;
		phone.locked = true;
		thread.rerender("conversation");
		appBecomes("background");
		phone.locked = false;
		thread.rerender("conversation");
		expect(readThrough()).toEqual([]);

		appBecomes("active");
		expect(readThrough()).toEqual(["item-3"]);

		appBecomes("background");
		server.items = [message(4, false, "Still there?"), ...server.items];
		thread.rerender("conversation");
		expect(readThrough()).toEqual(["item-3"]);
		appBecomes("active");
		expect(readThrough()).toEqual(["item-3", "item-4"]);
	});

	it("waits for the launch cover to leave", () => {
		mountHosts();
		const thread = renderHook(
			(covered: boolean) => useThread("conversation", { covered }),
			true as boolean
		);
		expect(readThrough()).toEqual([]);
		thread.rerender(false);
		expect(readThrough()).toEqual(["item-3"]);
	});

	it("waits for something released", () => {
		server.items = [{ ...message(3, true, "Hi"), ordinal: undefined }];
		open();
		expect(readThrough()).toEqual([]);
	});

	describe("a message that comes while they read further up", () => {
		const comes = (thread: Thread, nth: number, mine = false) => {
			server.items = [message(nth, mine, "Hi"), ...server.items];
			thread.rerender("conversation");
		};
		const unseen = (thread: Thread) => thread.result().state.unseen;

		it("stays unread, and in the pill, until they are at the newest again", () => {
			const thread = open();
			const list = listOf(thread, false);
			comes(thread, 4);
			comes(thread, 5);
			comes(thread, 6, true);
			expect([unseen(thread), readThrough()]).toEqual([2, ["item-3"]]);

			list.moveTo(true);
			expect([unseen(thread), readThrough()]).toEqual([
				0,
				["item-3", "item-5"],
			]);
		});

		it("isn't read by coming back to the app, or by older messages loading", () => {
			const thread = open();
			listOf(thread, false);
			comes(thread, 4);
			appBecomes("background");
			appBecomes("active");
			server.status = "LoadingMore";
			thread.rerender("conversation");
			server.items = [...server.items, message(2, false, "Older")];
			server.status = "Exhausted";
			thread.rerender("conversation");
			expect(unseen(thread)).toBe(1);
			expect(readThrough()).not.toContain("item-4");
		});

		const olderPage = (thread: Thread, ...older: unknown[]) => {
			server.status = "LoadingMore";
			thread.rerender("conversation");
			server.items = [...server.items, ...older];
			server.status = "Exhausted";
			thread.rerender("conversation");
		};

		it.each([
			["the same moment as", 0],
			["a moment after", 5],
		])(
			"isn't one from an older page, written %s the oldest they had",
			(_, later) => {
				const thread = open();
				listOf(thread, false);
				phone.tap.mockClear();
				const [oldest] = server.items as { createdAt: number }[];
				olderPage(thread, {
					...message(2, false, "Older"),
					createdAt: (oldest?.createdAt ?? 0) + later,
				});
				expect(unseen(thread)).toBe(0);
				expect(phone.tap).not.toHaveBeenCalled();
			}
		);

		it("isn't read when it was let through late into an older page, until they are at the newest", () => {
			const thread = open();
			const list = listOf(thread, false);
			olderPage(thread, { ...message(2, false, "Held"), ordinal: 9 });
			expect(readThrough()).toEqual(["item-3"]);
			list.moveTo(true);
			expect(readThrough()).toEqual(["item-3", "item-2"]);
		});

		it("isn't read either when one of yours was let through after it", () => {
			server.items = [
				{ ...message(4, true, "Mine"), ordinal: 9 },
				message(3, false, "Now is good."),
			];
			const thread = open();
			listOf(thread, false);
			olderPage(thread, { ...message(2, false, "Held"), ordinal: 7 });
			expect(readThrough()).toEqual(["item-3"]);
			// The list can go and come back meanwhile, as when chat is turned off and on.
			act(() => thread.result().actions.setList(null));
			expect(readThrough()).toEqual(["item-3"]);
			listOf(thread, false).moveTo(true);
			expect(readThrough()).toEqual(["item-3", "item-2"]);
		});

		it("is still unread if they leave before they reach it, and read as they open the thread again", () => {
			const thread = open();
			listOf(thread, false);
			comes(thread, 4);
			thread.unmount();
			expect(readThrough()).toEqual(["item-3"]);
			expect(unseen(open())).toBe(0);
			expect(readThrough()).toEqual(["item-3", "item-4"]);
		});

		it("waits while the list is off screen, and is read in the one that takes its place", () => {
			const thread = open();
			listOf(thread, false);
			comes(thread, 4);
			act(() => thread.result().actions.setList(null));
			expect([unseen(thread), readThrough()]).toEqual([1, ["item-3"]]);

			listOf(thread, false).moveTo(true);
			expect([unseen(thread), readThrough()]).toEqual([
				0,
				["item-3", "item-4"],
			]);
		});

		it("isn't left unread when the newest is reached just as it comes", () => {
			const thread = open();
			const { ref } = listOf(thread, false);
			const { getState } = ref;
			let asked = 0;
			// The end is reached after it was asked about, and before anything listens for it.
			ref.getState = () => {
				asked += 1;
				return {
					...getState(),
					isWithinMaintainScrollAtEndThreshold: asked > 1,
				};
			};
			comes(thread, 4);
			expect([unseen(thread), readThrough()]).toEqual([
				0,
				["item-3", "item-4"],
			]);
		});
	});

	it("marks once however often they go up and back, with nothing new", () => {
		const thread = open();
		const list = listOf(thread, true);
		server.items = [message(4, false, "Hi"), ...server.items];
		thread.rerender("conversation");
		for (const end of [false, true, false, true, false]) {
			list.moveTo(end);
		}
		expect(thread.result().state.unseen).toBe(0);
		expect(readThrough()).toEqual(["item-3", "item-4"]);
	});

	it("waits for the thread to be in front, though the list went on to the newest", () => {
		const thread = open();
		listOf(thread, true);
		phone.focused = false;
		server.items = [message(4, false, "Hi"), ...server.items];
		thread.rerender("conversation");
		expect(readThrough()).toEqual(["item-3"]);
		phone.focused = true;
		thread.rerender("conversation");
		expect(readThrough()).toEqual(["item-3", "item-4"]);
	});
});

describe("mute and archive, from the name", () => {
	it("shows a mute until it runs out, and asks for this chat", async () => {
		// The test's minute is 0.
		server.own = { archived: true, mute: { until: 1 } };
		const thread = open();
		expect(thread.result().state.own).toMatchObject({
			archived: true,
			muted: true,
		});

		await start(() => thread.result().actions.act("unarchive"));
		expect(phone.acted).toHaveBeenCalledWith("unarchive", {
			clerkUserId: expect.any(String),
			conversationId: THREAD.conversationId,
		});

		server.own = { archived: false, mute: { until: 0 } };
		thread.rerender("conversation");
		expect(thread.result().state.own).toMatchObject({
			archived: false,
			muted: false,
		});
	});

	it("says a message is seen only once they have been at the newest: an unseen one keeps the chat in their list", async () => {
		const [before, arrival] = [
			message(4, false, "First"),
			message(5, false, "Second"),
		];
		server.items = [before];
		const thread = open();
		listOf(thread, false);
		server.items = [arrival, before];
		thread.rerender("conversation");
		expect(thread.result().state.unseen).toBe(1);
		const archive = () => start(() => thread.result().actions.act("archive"));
		await archive();
		listOf(thread, true);
		await archive();
		expect(
			phone.acted.mock.calls.map(([name, { seenItemId }]) => [name, seenItemId])
		).toEqual([
			["archive", before.itemId],
			["archive", arrival.itemId],
		]);
	});

	it("does nothing while Xolace can't be reached", async () => {
		phone.cantReach = true;
		const thread = open();
		await start(() => thread.result().actions.act("archive"));
		expect(thread.result().state.connected).toBe(false);
		expect(phone.acted).not.toHaveBeenCalled();
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
	});
});

describe("a reaction", () => {
	const HEART = { emoji: "❤️", mine: true };
	const reactionsOf = (thread: Thread) =>
		rowsOf(thread).map(({ reactions }) => reactions);
	const react = (thread: Thread, emoji: string | null) =>
		start(() =>
			thread.result().actions.react(message(3, false, "").itemId, emoji)
		);
	/** The server takes each one when it is told to. */
	const answers = () => {
		const waiting: PromiseWithResolvers<null>[] = [];
		phone.acted.mockImplementation(() => {
			const answer = Promise.withResolvers<null>();
			waiting.push(answer);
			return answer.promise;
		});
		return waiting;
	};
	const serverHas = (...reactions: object[]) => {
		server.items = [
			{ ...message(3, false, "Now is good."), reactions: reactions as never },
		];
	};

	it("shows from the tap beside theirs, takes the place of my last one, and goes when taken off", async () => {
		const THEIRS = { emoji: "🙏", mine: false };
		serverHas(THEIRS);
		const waiting = answers();
		const thread = open();
		await react(thread, "❤️");
		expect(reactionsOf(thread)).toEqual([[THEIRS, HEART]]);
		expect(phone.acted).toHaveBeenCalledWith("react", {
			clerkUserId: "user_me",
			conversationId: THREAD.conversationId,
			emoji: "❤️",
			itemId: "item-3",
		});

		await react(thread, "👍");
		expect(reactionsOf(thread)).toEqual([
			[THEIRS, { emoji: "👍", mine: true }],
		]);
		// The first one's answer, late, says nothing of the second.
		serverHas(THEIRS, HEART);
		await start(() => waiting[0]?.resolve(null));
		expect(reactionsOf(thread)).toEqual([
			[THEIRS, { emoji: "👍", mine: true }],
		]);

		await react(thread, null);
		expect(reactionsOf(thread)).toEqual([[THEIRS]]);
	});

	it("stays where my last one was, as the server keeps it", async () => {
		const THEIRS = { emoji: "🙏", mine: false };
		serverHas(HEART, THEIRS);
		answers();
		const thread = open();
		await react(thread, "👍");
		expect(reactionsOf(thread)).toEqual([
			[{ emoji: "👍", mine: true }, THEIRS],
		]);
	});

	it("is what the server says once it has answered, or refused", async () => {
		const waiting = answers();
		const thread = open();
		await react(thread, "❤️");
		await start(() => waiting[0]?.reject(refusal("message_unavailable")));
		expect(reactionsOf(thread)).toEqual([undefined]);

		await react(thread, "❤️");
		serverHas({ emoji: "😮", mine: true });
		await start(() => waiting[1]?.resolve(null));
		expect(reactionsOf(thread)).toEqual([[{ emoji: "😮", mine: true }]]);
	});

	it("blames the connection only when the server didn't say no", async () => {
		const waiting = answers();
		const thread = open();
		await react(thread, "❤️");
		await start(() => waiting[0]?.reject(refusal("message_unavailable")));
		await react(thread, "❤️");
		await start(() => waiting[1]?.reject(new Error("Connection lost")));
		expect(phone.toast.mock.calls).toEqual([
			["Couldn't save that", { variant: "danger" }],
			[
				"Couldn't save that",
				{
					description: "Check your connection and try again.",
					variant: "danger",
				},
			],
		]);
	});

	it("isn't handed over while Xolace can't be reached, when it would go later with no one knowing", async () => {
		phone.cantReach = true;
		const thread = open();
		await react(thread, "❤️");
		expect(phone.acted).not.toHaveBeenCalled();
		expect(reactionsOf(thread)).toEqual([undefined]);
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
	});
});

describe("what they sent, changed or taken back", () => {
	const SENT = message(3, true, "See you at ten");
	const MINUTE = 60_000;
	const last = (thread: Thread) => {
		const row = rowsOf(thread).at(-1);
		if (!row) {
			throw new Error("no message");
		}
		return row;
	};
	/** They are asked first, and say yes. */
	const saysYes = () =>
		phone.alert.mockImplementation((_, __, buttons) => buttons[1].onPress());

	it("offers Edit for 15 minutes, and Delete for as long as it is there, also to one who can't send", () => {
		server.items = [SENT];
		const thread = open();
		const own = last(thread);
		const offered = (row: typeof own, minutes: number, canSend = true) =>
			offersOf(
				row,
				{ react: canSend, send: canSend },
				SENT.createdAt + minutes * MINUTE
			).actions;
		expect(offered(own, 14)).toEqual(["reply", "copy", "edit", "delete"]);
		expect(offered(own, 15)).toEqual(["reply", "copy", "delete"]);
		expect(offered(own, 1, false)).toEqual(["copy", "delete"]);

		server.items = [{ ...SENT, parts: [], removed: "deleted" }];
		thread.rerender("conversation");
		expect(offered(last(thread), 1)).toEqual([]);
	});

	it("offers Report last, on theirs alone, in any chat, until Xolace has removed it", () => {
		const theirs = message(3, false, "Send me your number");
		const offered = (item: TimelineItem | typeof SENT, canSend = true) => {
			server.items = [item];
			const chat = open();
			return offersOf(
				last(chat),
				{ react: canSend, send: canSend },
				SENT.createdAt
			).actions;
		};
		expect(offered(SENT)).not.toContain("report");
		expect(offered(theirs)).toEqual(["reply", "copy", "report"]);
		expect(offered(theirs, false)).toEqual(["copy", "report"]);
		// Under the divider, and off without a connection.
		expect(apartFrom(offered(theirs))).toBe(2);
		expect(needsServer("report")).toBe(true);
		const gone = { ...theirs, parts: [] };
		expect(offered({ ...gone, removed: "deleted" })).toEqual(["report"]);
		expect(offered({ ...gone, removed: "hidden" })).toEqual([]);
	});

	it("opens the report sheet on a message, once there is a connection", async () => {
		const thread = open();
		const reports = () =>
			start(() => thread.result().actions.reportMessage(SENT.itemId));
		phone.cantReach = true;
		thread.rerender("conversation");
		await reports();
		expect(phone.push).not.toHaveBeenCalled();
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
		phone.cantReach = false;
		thread.rerender("conversation");
		await reports();
		expect(phone.push).toHaveBeenCalledWith({
			params: { conversationId: THREAD.conversationId, itemId: SENT.itemId },
			pathname: "/chat/report",
		});
	});

	it("offers to report the other person by name, also once they have blocked them", () => {
		const own = () => open().result().state.own;
		expect(own()?.reports).toBe("River");
		server.youBlocked = true;
		expect(own()).toMatchObject({ canBlock: false, reports: "River" });
	});

	it("opens their Xolacer's page from the chat's menu, where they have one", async () => {
		expect(open().result().state.own?.profile).toBe(false);
		server.xolacerProfileId = "river";
		const thread = open();
		expect(thread.result().state.own?.profile).toBe(true);
		await start(() => thread.result().actions.act("profile"));
		expect(phone.push).toHaveBeenCalledWith({
			params: { profileId: "river" },
			pathname: "/xolacers/[profileId]",
		});
	});

	it("opens the report sheet on the person from the chat's menu", async () => {
		const thread = open();
		await start(() => thread.result().actions.act("report"));
		expect(phone.push).toHaveBeenCalledWith({
			params: { conversationId: THREAD.conversationId },
			pathname: "/chat/report",
		});
	});

	it("offers a reaction to what is still there, to one who can send", () => {
		const reacts = (chat: Thread) => {
			const { state } = chat.result();
			if (state.phase !== "ready") {
				throw new Error(state.phase);
			}
			return offersOf(last(chat), canIn(state), SENT.createdAt).reacts;
		};
		server.items = [SENT];
		const thread = open();
		expect(reacts(thread)).toBe(true);
		server.items = [{ ...SENT, parts: [], removed: "deleted" }];
		thread.rerender("conversation");
		expect(reacts(thread)).toBe(false);
		server.items = [SENT];
		server.composer = { state: "ended" };
		thread.rerender("conversation");
		expect(reacts(thread)).toBe(false);
	});

	it("tells one that was deleted from one Xolace removed, and from what is still said", () => {
		server.items = [
			{ ...message(5, false, ""), parts: [], removed: "hidden" },
			{ ...message(4, true, ""), parts: [], removed: "deleted" },
			message(3, false, "This message was deleted"),
		];
		expect(rowsOf(open()).map(({ removed, text }) => [removed, text])).toEqual([
			[undefined, "This message was deleted"],
			["deleted", "You deleted a message"],
			["hidden", "Removed by Xolace"],
		]);
	});

	it("shows its author an edit that is checked, and the old words with the reason once it is blocked", () => {
		const edit = { editId: "x", text: "Find me at @river" };
		server.items = [{ ...SENT, edit }];
		const thread = open();
		expect(last(thread)).toMatchObject({
			onItsWay: "sending",
			text: edit.text,
		});
		const blocked = { reason: "contact_details", text: "No contact details." };
		server.items = [{ ...SENT, edit: { ...edit, blocked } }];
		thread.rerender("conversation");
		expect(last(thread)).toMatchObject({
			onItsWay: undefined,
			text: "See you at ten",
			unsentEdit: { reason: blocked.text, text: edit.text },
		});
	});

	it("says once why an edit was blocked, after they saw it being checked", () => {
		const thread = open();
		const shows = (edit?: object) => {
			server.items = [{ ...SENT, edit }];
			thread.rerender("conversation");
		};
		shows({ editId: "x", text: "Find me at @river" });
		expect(phone.announce).not.toHaveBeenCalled();
		const blocked = { blocked: WHY, editId: "x", text: "Find me at @river" };
		shows(blocked);
		shows({ ...blocked });
		// The next one is being checked, and is let through.
		shows({ editId: "y", text: "See you at nine" });
		shows();
		expect(phone.announce.mock.calls).toEqual([
			["Edit not sent. It reads as a threat."],
		]);
	});

	it("says why an edit was blocked that never showed as being checked", async () => {
		server.items = [SENT];
		const thread = open();
		const answered = Promise.withResolvers<null>();
		phone.acted.mockReturnValue(answered.promise);
		await start(() => {
			thread.result().actions.editMessage(SENT.itemId, "Find me at @river");
		});
		server.items = [
			{
				...SENT,
				edit: { blocked: WHY, editId: "x", text: "Find me at @river" },
			},
		];
		thread.rerender("conversation");
		await start(() => answered.resolve(null));
		thread.rerender("conversation");
		expect(phone.announce.mock.calls).toEqual([
			["Edit not sent. It reads as a threat."],
		]);
	});

	it("keeps no time that has passed under an edit they were restricted for", async () => {
		const until = at(0, 23, 15);
		server.items = [SENT];
		server.composer = { state: "restricted", until };
		const thread = open();
		phone.acted.mockRejectedValue(
			new ConvexError({ code: "restricted", until })
		);
		await start(() =>
			thread.result().actions.editMessage(SENT.itemId, "See you at nine")
		);
		thread.rerender("conversation");
		expect(last(thread)).toMatchObject({
			unsentEdit: { reason: expect.stringMatching(UNTIL) },
		});
		// Its time is up too, but they still can't write.
		phone.minute = SENT.createdAt + 15 * 60_000;
		thread.rerender("conversation");
		expect(last(thread)).toMatchObject({
			unsentEdit: { reason: expect.stringMatching(UNTIL) },
		});
		phone.minute = 0;
		server.composer = { state: "can_send" };
		thread.rerender("conversation");
		expect(last(thread)).toMatchObject({
			unsentEdit: { reason: "Something went wrong. Try again." },
		});
		// By now there is nothing left to try.
		phone.minute = SENT.createdAt + 15 * 60_000 - 1;
		thread.rerender("conversation");
		expect(last(thread)).toMatchObject({
			unsentEdit: { reason: "Something went wrong. Try again." },
		});
		phone.minute += 1;
		thread.rerender("conversation");
		expect(last(thread)).toMatchObject({
			unsentEdit: { reason: "A message can only be edited for 15 minutes." },
		});
	});

	it("says nothing of an edit that was blocked before the thread opened", () => {
		server.items = [
			{ ...SENT, edit: { blocked: WHY, editId: "x", text: "@river" } },
		];
		open().rerender("conversation");
		expect(phone.announce).not.toHaveBeenCalled();
	});

	it("tells of the card for an edit after its block", () => {
		server.items = [SENT];
		const thread = open();
		const beside = card(SENT, { kind: "crisis_resources", resources: [] });
		const edit = { editId: "x", text: "@river" };
		server.items = [beside, { ...SENT, edit }];
		thread.rerender("conversation");
		expect(phone.announce).not.toHaveBeenCalled();
		server.items = [beside, { ...SENT, edit: { ...edit, blocked: WHY } }];
		thread.rerender("conversation");
		expect(phone.announce.mock.calls).toEqual([
			["Edit not sent. It reads as a threat."],
			[
				"Xolace added a card to this chat. River can't see it.",
				{ queue: true },
			],
		]);
	});

	it("asks before it deletes, and does nothing until they say yes", async () => {
		server.items = [SENT];
		const thread = open();
		const deletes = () =>
			start(() => thread.result().actions.deleteMessage(SENT.itemId, true));
		await deletes();
		expect(phone.alert).toHaveBeenCalledOnce();
		expect(phone.acted).not.toHaveBeenCalled();
		saysYes();
		await deletes();
		expect(phone.acted.mock.calls).toEqual([
			[
				"remove",
				{
					clerkUserId: "user_me",
					conversationId: THREAD.conversationId,
					itemId: SENT.itemId,
				},
			],
		]);
	});

	it("doesn't ask without a connection, which it needs", async () => {
		server.items = [SENT];
		phone.cantReach = true;
		const thread = open();
		await start(() => thread.result().actions.deleteMessage(SENT.itemId, true));
		expect(phone.alert).not.toHaveBeenCalled();
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
	});

	it("says so when an edit couldn't be given up, but not of a message that is already gone", async () => {
		const blocked = { blocked: WHY, editId: "x", text: "@river" };
		server.items = [{ ...SENT, edit: blocked }];
		const thread = open();
		const discards = () =>
			start(() => thread.result().actions.discardEdit(SENT.itemId));
		phone.acted.mockRejectedValueOnce(refusal("message_unavailable"));
		await discards();
		expect(phone.toast).not.toHaveBeenCalled();
		phone.acted.mockRejectedValueOnce(new Error("Server Error"));
		await discards();
		expect(phone.toast).toHaveBeenCalledOnce();
	});

	it("isn't deleted when the connection dropped before they said yes: it would go later, or never", async () => {
		server.items = [SENT];
		const thread = open();
		await start(() => thread.result().actions.deleteMessage(SENT.itemId, true));
		phone.cantReach = true;
		thread.rerender("conversation");
		await start(() => phone.alert.mock.calls[0]?.[2][1].onPress());
		expect(phone.acted).not.toHaveBeenCalled();
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
	});

	it("says so when it couldn't be deleted, but not of one that is already gone", async () => {
		server.items = [SENT];
		saysYes();
		const thread = open();
		const deletes = () =>
			start(() => thread.result().actions.deleteMessage(SENT.itemId, true));
		phone.acted.mockRejectedValueOnce(refusal("message_unavailable"));
		await deletes();
		expect(phone.toast).not.toHaveBeenCalled();
		phone.acted.mockRejectedValueOnce(new Error("Server Error"));
		await deletes();
		expect(phone.toast).toHaveBeenCalledOnce();
	});
});
