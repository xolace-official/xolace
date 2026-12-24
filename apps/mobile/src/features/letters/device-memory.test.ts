import { describe, expect, it, vi } from "vitest";
import {
	FRESH,
	type Kept,
	keptFor,
	validKept,
	withPatch,
} from "./device-memory";
import { END_CARD_FRESH } from "./letters-model";

vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: null }) }));

const A_DRAFT: Kept = {
	endCard: { offUntil: 0, passes: 2, shownAt: 1000 },
	forWho: "Grief",
	held: "",
	owner: "user_a",
	text: "Something that helped me on a bad week.",
};

describe("what letters keep on the device", () => {
	it("reads a well-formed store back as it was", () => {
		expect(validKept(A_DRAFT)).toEqual(A_DRAFT);
	});

	it("shows another account's draft as fresh", () => {
		expect(keptFor(A_DRAFT, "user_b")).toEqual({ ...FRESH, owner: "user_b" });
		expect(keptFor(A_DRAFT, "user_a")).toBe(A_DRAFT);
	});

	it("wipes A's draft and memory when B writes on the same device", () => {
		const b = withPatch(A_DRAFT, "user_b", { text: "Hello" });
		expect(b).toEqual({ ...FRESH, owner: "user_b", text: "Hello" });
		expect(b.endCard).toEqual(END_CARD_FRESH);
	});
});
