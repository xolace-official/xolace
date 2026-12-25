/** Sending through the data hook, on a fake server: what the thread shows, and what PostHog hears. */
import { type FunctionReference, getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { at, message, NOW, THREAD } from "../dev/fixtures";

const phone = vi.hoisted(() => ({
	announce: vi.fn(),
	capture: vi.fn(),
	copy: vi.fn(),
	offline: false,
	send: vi.fn(),
	toast: vi.fn(),
}));
const server = vi.hoisted(() => ({
	composer: { state: "can_send" } as object,
	items: [] as unknown[],
}));

vi.mock("convex/react", () => ({
	useMutation: () => phone.send,
	usePaginatedQuery: () => ({
		loadMore: vi.fn(),
		results: server.items,
		status: "Exhausted",
	}),
	useQuery: (query: FunctionReference<"query">) =>
		getFunctionName(query).endsWith("status")
			? { live: true }
			: { ...THREAD, composer: server.composer },
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: phone.copy }));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: phone.capture }),
}));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/lib/announce", () => ({ announce: phone.announce }));
vi.mock("@/lib/connection/use-connection", () => ({
	useOffline: () => phone.offline,
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	MINUTE_MS: 60_000,
	useQueryNow: () => 0,
}));
vi.mock("@/lib/day-clock", () => ({ useLocalNow: () => NOW }));

const UNTIL = /^You can't send messages until .*15/;

let useThread: typeof import("./use-thread").useThread;
let clearAccountDeviceData: () => Promise<void>;

const refusal = (code: string, more = {}) => new ConvexError({ code, ...more });

const open = () => renderHook((id: string) => useThread(id), "conversation");
type Thread = ReturnType<typeof open>;

function rowsOf(thread: Thread) {
	const { state } = thread.result();
	return state.phase === "ready"
		? state.rows.filter((row) => row.kind === "message")
		: [];
}
const textsOf = (thread: Thread) => rowsOf(thread).map((row) => row.text);

const send = (thread: Thread, text: string) =>
	act(() => thread.result().actions.send(text));

/** Runs what isn't waited for, and lets it render. */
const start = (run: () => unknown) =>
	act(() => {
		run();
		return Promise.resolve();
	});

/** Sends that wait for the server's answer, in the order they left. */
function answeredByHand() {
	const answers: Array<{
		done: (receipt: { seq: number }) => void;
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

beforeEach(async () => {
	vi.resetModules();
	vi.resetAllMocks();
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	phone.offline = false;
	phone.send.mockResolvedValue({ seq: 4 });
	server.composer = { state: "can_send" };
	server.items = [message(3, false, "Now is good.", at(0, 21))];
	({ useThread } = await import("./use-thread"));
	({ clearAccountDeviceData } = await import(
		"@/lib/storage/account-device-data"
	));
	return () => vi.useRealTimers();
});

describe("a message being sent", () => {
	it("shows at once, and stays one row as the server's copy takes its place", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		let sent: Promise<boolean> | undefined;
		await start(() => {
			sent = thread.result().actions.send("Hi");
		});
		expect(textsOf(thread)).toEqual(["Now is good.", "Hi"]);
		const { id } = rowsOf(thread)[1] ?? {};

		const { clientId } = phone.send.mock.calls[0]?.[0] ?? {};
		server.items = [{ ...message(4, true, "Hi"), clientId }, ...server.items];
		thread.rerender("conversation");
		expect(rowsOf(thread).map((row) => row.id)).toEqual(["item-3", id]);

		await start(() => answers[0]?.done({ seq: 4 }));
		expect(await sent).toBe(true);
		expect(rowsOf(thread).map((row) => row.id)).toEqual(["item-3", id]);
	});

	it("tells PostHog it was sent, and whether it waited for a connection", async () => {
		const thread = open();
		await send(thread, "Hi");
		phone.offline = true;
		thread.rerender("conversation");
		await send(thread, "Hi again");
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
		["a code from a later server", {}, "Something went wrong."],
	])("%s: stays in the thread with the reason", async (code, more, reason) => {
		phone.send.mockRejectedValue(refusal(code, more));
		const thread = open();
		expect(await send(thread, "Hi")).toBe(false);
		expect(rowsOf(thread).at(-1)).toMatchObject({
			notSent: expect.stringMatching(reason),
			text: "Hi",
		});
	});

	it("tells PostHog why, from a fixed list, and nothing of what it said", async () => {
		phone.send
			.mockRejectedValueOnce(refusal("blocked"))
			.mockRejectedValueOnce(refusal("a code from a later server"))
			.mockRejectedValueOnce(new Error("Server Error"));
		const thread = open();
		await send(thread, "one");
		await send(thread, "two");
		await send(thread, "three");
		expect(phone.capture.mock.calls).toEqual([
			["chat_message_not_sent", { reason: "blocked" }],
			["chat_message_not_sent", { reason: "other" }],
			["chat_message_not_sent", { reason: "other" }],
		]);
	});

	it("keeps its place: in the order they left, above what came later", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		await start(() => {
			thread.result().actions.send("first");
			thread.result().actions.send("second");
		});
		await start(() => answers[1]?.refuse(refusal("rate_limited")));
		await start(() => answers[0]?.refuse(refusal("rate_limited")));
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
		await start(() => answers[0]?.done({ seq: 4 }));
		await start(() => answers[1]?.refuse(refusal("rate_limited")));
		expect(textsOf(thread)).toEqual(["Now is good.", "first", "second"]);
	});

	it("stays where it was last seen, below what arrived while it was on its way", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		const arrives = (seq: number, text: string) => {
			server.items = [message(seq, false, text), ...server.items];
			thread.rerender("conversation");
		};
		await start(() => {
			thread.result().actions.send("first");
			thread.result().actions.send("second");
		});
		arrives(4, "You there?");
		const seen = ["Now is good.", "You there?", "first", "second"];
		expect(textsOf(thread)).toEqual(seen);

		await start(() => answers[1]?.refuse(refusal("rate_limited")));
		expect(textsOf(thread)).toEqual(seen);
		await start(() => answers[0]?.refuse(refusal("rate_limited")));
		expect(textsOf(thread)).toEqual(seen);

		arrives(5, "Hello?");
		expect(textsOf(thread)).toEqual([...seen, "Hello?"]);
	});

	it("says and tracks nothing once its account has signed out", async () => {
		const [answers, thread] = [answeredByHand(), open()];
		await start(() => thread.result().actions.send("Hi"));
		await act(() => clearAccountDeviceData());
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

		await act(() => clearAccountDeviceData());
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
		).toBe("This chat is full.");
	});

	it("says until when a restriction runs, on this phone's clock", () => {
		expect(
			closedFor({ state: "restricted", text: "Not now.", until: at(0, 23, 15) })
		).toMatch(UNTIL);
	});
});
