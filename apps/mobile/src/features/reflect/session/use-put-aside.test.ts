/**
 * Failure modes: a question they swapped away is back when the app restarts, or stays
 * on Today's card; putting one aside takes away another that is still waiting.
 */
import { act } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import { renderHook } from "@/lib/test/mount-hook";
import { type PendingEventPrompt, useAppStore } from "@/store/store";
import type { Opening } from "../reflect-model";
import { usePutAside } from "./use-put-aside";

vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

type Update = (store: object, args: { eventId: string }) => void;
const server = vi.hoisted(() => ({
	clear: vi.fn(() => Promise.resolve(null)),
	update: undefined as undefined | Update,
}));
vi.mock("convex/react", () => ({
	useMutation: () => ({
		withOptimisticUpdate: (update: Update) => {
			server.update = update;
			return server.clear;
		},
	}),
}));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("./report-failure", () => ({ reportFailure: vi.fn() }));

const text = "Who do you call?";
const MONTHLY: Opening = {
	kind: "question",
	ref: "e1",
	source: "monthly",
	text,
};
const LIBRARY: Opening = { ...MONTHLY, ref: "l1", source: "library" };
const waiting = (more: object) =>
	({ expiresAt: 1, text, userId: "user_1", ...more }) as PendingEventPrompt;

const putAside = (opening: Opening, chosen: PendingEventPrompt) => {
	useAppStore.setState({ pendingEventPrompt: chosen });
	const hook = renderHook(() => usePutAside(), undefined);
	act(() => hook.result()(opening));
	hook.unmount();
};
/** What a restart of the app would find. */
const saved = async () =>
	JSON.parse((await zustandJSONStorage.getItem("xolace-app")) ?? "{}").state
		.pendingEventPrompt;

beforeEach(() => {
	vi.clearAllMocks();
});

describe("a question they swapped away", () => {
	it.each([
		[
			"the month's",
			MONTHLY,
			{ eventId: "e1" },
			[[{ clerkUserId: "user_1", eventId: "e1" }]],
		],
		["a library read's", LIBRARY, { fromEntryId: "l1" }, []],
	])("is gone after a restart too: %s", async (_, opening, chosen, told) => {
		putAside(opening, waiting(chosen));
		expect(await saved()).toBeNull();
		expect(server.clear.mock.calls).toEqual(told);
	});

	it("leaves someone else's, though they chose the same one", async () => {
		const theirs = waiting({ eventId: "e1", userId: "user_2" });
		putAside(MONTHLY, theirs);
		expect(await saved()).toEqual(theirs);
	});

	it("leaves another that is waiting", async () => {
		const next = waiting({ eventId: "e2" });
		putAside(MONTHLY, next);
		expect(await saved()).toEqual(next);
	});

	it.each([
		["e1", [[null]]],
		["e2", []],
	])(
		"leaves Today's card at once, but not another month's (%s)",
		(eventId, set) => {
			putAside(MONTHLY, waiting({ eventId: "e1" }));
			const setQuery = vi.fn();
			server.update?.(
				{ getQuery: () => ({ eventId }), setQuery },
				{ eventId: "e1" }
			);
			expect(setQuery.mock.calls.map(([, , value]) => [value])).toEqual(set);
		}
	);
});
