import { describe, expect, it } from "vitest";
import {
	initialState,
	reducer,
} from "@/features/reflect/session/reflection-reducer";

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
});
