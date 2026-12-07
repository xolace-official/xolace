import { describe, expect, it } from "vitest";
import { STATE } from "../dev/fixtures";
import { nextText } from "./next-text";

const NAMES = { family: "Family", work: "Work & Studies" } as const;
const partName = (d: string) => NAMES[d as keyof typeof NAMES] ?? d;

describe("nextText", () => {
	it("has no words for an insights card without its part", () => {
		expect(nextText("unlock", STATE.cards, partName)).toBeNull();
	});
});
