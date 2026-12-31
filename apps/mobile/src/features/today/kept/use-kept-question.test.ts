/**
 * The kept question on Today. Failure modes: a tap opens Reflect with something else;
 * one they let go is still asked there; letting it go drops another question they chose.
 */
import { getFunctionName } from "convex/server";
import { act } from "react";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useAppStore } from "@/store/store";
import { useKeptQuestion } from "./use-kept-question";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const captureException = vi.hoisted(() => vi.fn());
const letGo = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));
const remind = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));
const KEPT = {
	expiresAt: 5_000_000_000_000,
	keptId: "k1",
	text: "What changed?",
};
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("convex/react", () => ({
	useMutation: (ref: never) => ({
		withOptimisticUpdate: () =>
			getFunctionName(ref) === "keptQuestions/remind:choose" ? remind : letGo,
	}),
	useQuery: () => ({ ...KEPT, ...reminder, sessionId: "s1" }),
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 10,
}));
vi.mock("@sentry/react-native", () => ({ captureException }));

let reminder: { remindAt?: number } = {};
const pending = () => useAppStore.getState().pendingEventPrompt;
const run = (what: "choose" | "letGo" | "turnOffReminder") => {
	const hook = renderHook(() => useKeptQuestion(), undefined);
	act(() => hook.result()[what]());
	hook.unmount();
};

beforeEach(() => {
	letGo.mockClear();
	reminder = {};
	useAppStore.setState({ pendingEventPrompt: null });
});

it("hands Reflect the question as theirs, picked just now", () => {
	run("choose");
	expect(pending()).toEqual({
		...KEPT,
		pickedAt: expect.any(Number),
		userId: "user_1",
	});
});

it("takes it back from Reflect when they let it go", () => {
	run("choose");
	run("letGo");
	expect(pending()).toBeNull();
	expect(letGo).toHaveBeenCalledWith({ clerkUserId: "user_1", keptId: "k1" });
});

it("leaves another question they chose", () => {
	const other = { expiresAt: 1, text: "Who do you call?", userId: "user_1" };
	useAppStore.setState({ pendingEventPrompt: other });
	run("letGo");
	expect(pending()).toEqual(other);
});

it("reports a let go that failed", async () => {
	const down = new Error("down");
	letGo.mockRejectedValueOnce(down);
	run("letGo");
	await vi.waitFor(() => expect(captureException).toHaveBeenCalledWith(down));
});

it.each([
	["none asked for", undefined, false],
	["one still to come", 11, true],
	["one that has gone", 9, false],
])("says a reminder is coming for %s", (_, remindAt, coming) => {
	reminder = { remindAt };
	const hook = renderHook(() => useKeptQuestion(), undefined);
	expect(hook.result().kept?.reminder).toBe(coming);
	hook.unmount();
});

it("turns the reminder off as theirs, by the session that kept it", () => {
	reminder = { remindAt: 11 };
	run("turnOffReminder");
	expect(remind).toHaveBeenCalledWith({
		clerkUserId: "user_1",
		on: false,
		sessionId: "s1",
	});
});
