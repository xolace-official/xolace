/**
 * Failure modes: a failed read takes the app down where the built-in question
 * should show; a question seen with no connection is asked again on reopening.
 */
import { useState } from "react";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { Opening } from "../reflect-model";
import { useMarkShown, useOpeningQuestions } from "./use-opening-questions";

vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

type Update = (store: object, args: { questionId: string }) => void;
const server = vi.hoisted(() => ({
	answer: undefined as unknown,
	asked: {},
	mark: vi.fn(() => Promise.resolve(null)),
	update: undefined as undefined | Update,
}));
vi.mock("convex/react", () => ({
	useMutation: () => ({
		withOptimisticUpdate: (update: Update) => {
			server.update = update;
			return server.mark;
		},
	}),
	useQueries: (asked: { questions: { args: object } }) => {
		server.asked = asked.questions.args;
		return { questions: server.answer };
	},
}));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
// The test renderer's React is older than useEffectEvent.
vi.mock("react", async (original) => ({
	...(await original<typeof import("react")>()),
	useEffectEvent: <T>(event: T) => event,
}));
vi.mock("react-native", () => ({
	AppState: { addEventListener: () => ({ remove: () => undefined }) },
	Platform: { OS: "ios" },
}));
vi.mock("./report-failure", () => ({ reportFailure: vi.fn() }));

const FIRST = { questionId: "q1", text: "What is today asking of you?" };
const SECOND = { questionId: "q2", text: "How did you wake up feeling?" };
const PICKED: Opening = {
	kind: "question",
	ref: "q1",
	source: "picked",
	text: FIRST.text,
};

beforeEach(() => {
	vi.clearAllMocks();
});

const { TZ } = process.env;
afterEach(() => {
	vi.useRealTimers();
	if (TZ === undefined) {
		delete process.env.TZ;
	} else {
		process.env.TZ = TZ;
	}
});

describe("the questions Reflect may ask", () => {
	it("are the ones for the time on their own clock", () => {
		process.env.TZ = "Asia/Tokyo";
		vi.useFakeTimers({ now: Date.UTC(2026, 5, 10, 23) });
		renderHook(useOpeningQuestions, undefined);
		expect(server.asked).toMatchObject({ timeOfDay: "morning" });
		vi.setSystemTime(Date.UTC(2026, 5, 10, 9));
		renderHook(useOpeningQuestions, undefined);
		expect(server.asked).toMatchObject({ timeOfDay: "evening" });
	});

	it("are none, not a crash, when they can't be read", () => {
		server.answer = new Error("server error");
		expect(renderHook(useOpeningQuestions, undefined).result()).toBeUndefined();
	});
});

const markShown = (opening: Opening | null) => {
	const [marked, noteMarked] = useState<string[]>([]);
	useMarkShown(opening, { marked, noteMarked, swappedAway: [] });
};

describe("marking a question shown", () => {
	it("tells Xolace once, and only about a picked one", () => {
		const hook = renderHook(markShown, null as Opening | null);
		hook.rerender({ ...PICKED, ref: "e1", source: "library" });
		expect(server.mark).not.toHaveBeenCalled();
		hook.rerender(PICKED);
		hook.rerender({ ...PICKED });
		expect(server.mark.mock.calls).toEqual([
			[{ clerkUserId: "user_1", questionId: "q1" }],
		]);
	});

	it("takes it off the phone's list before Xolace answers", () => {
		renderHook(markShown, PICKED as Opening | null);
		const setQuery = vi.fn();
		server.update?.(
			{
				getAllQueries: () => [
					{ args: { now: 1 }, value: [FIRST, SECOND] },
					{ args: { now: 2 }, value: undefined },
				],
				setQuery,
			},
			{ questionId: "q1" }
		);
		expect(setQuery.mock.calls.map(([, , value]) => value)).toEqual([
			[SECOND],
			undefined,
		]);
	});
});
