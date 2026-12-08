import { describe, expect, it } from "vitest";
import {
	initialState,
	reducer,
	timedReducer,
} from "@/features/reflect/session/reflection-reducer";
import type {
	ReflectionAction,
	ReflectionState,
} from "@/features/reflect/session/types";

describe("reducer — draft retention", () => {
	const withDraft = {
		...initialState,
		entryText: "I keep",
		screen: "typing" as const,
	};

	it("keeps the entry text when the composer is dismissed", () => {
		const next = reducer(withDraft, { type: "DISMISS_TYPING" });
		expect(next.screen).toBe("idle");
		expect(next.entryText).toBe("I keep");
	});

	it("clears the entry text on an explicit discard", () => {
		expect(reducer(withDraft, { type: "DISCARD_DRAFT" }).entryText).toBe("");
	});

	it("still clears the entry text on RESET", () => {
		expect(reducer(withDraft, { type: "RESET" }).entryText).toBe("");
	});
});

describe("reducer — session errors", () => {
	it("keeps the error code beside the message", () => {
		const next = reducer(initialState, {
			code: "reflection_rate_limited",
			message: "Slow down a little.",
			type: "SESSION_ERROR",
		});
		expect(next.screen).toBe("error");
		expect(next.errorCode).toBe("reflection_rate_limited");
		expect(next.errorMessage).toBe("Slow down a little.");
	});

	it("has no code when an older session only carries a message", () => {
		const next = reducer(
			{ ...initialState, errorCode: "content_policy_violation" },
			{ message: "Something went wrong.", type: "SESSION_ERROR" }
		);
		expect(next.errorCode).toBeNull();
	});
});

describe("timedReducer — the typing clock", () => {
	const run = (steps: [ReflectionAction, number][]): ReflectionState =>
		steps.reduce(
			(state, [action, at]) => timedReducer(state, { ...action, at }),
			initialState
		);

	it("adds up each time the nudge held the writing", () => {
		const state = run([
			[{ type: "TAP_INPUT" }, 0],
			[{ type: "PAUSE_TIMEOUT" }, 8000],
			[{ type: "RESUME_TYPING" }, 9000],
			[{ type: "PAUSE_TIMEOUT" }, 20_000],
			[{ text: "more", type: "TEXT_CHANGE" }, 22_500],
		]);
		expect(state.typing.froze).toBe(true);
		expect(state.typing.frozeMs).toBe(3500);
		expect(state.typing.frozeAt).toBeNull();
	});
});
