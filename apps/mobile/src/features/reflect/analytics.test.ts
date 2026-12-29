import { describe, expect, it, vi } from "vitest";
import { trackOpeningAnswered } from "./analytics";

const opening = {
	kind: "question",
	ref: "q1",
	source: "picked",
	text: "What can wait until tomorrow?",
} as const;
const calm = { escalationTriggered: false, opening, safeguardLevel: "none" };

const sent = (session: object) => {
	const capture = vi.fn();
	trackOpeningAnswered({ capture }, {
		...calm,
		...session,
	} as Parameters<typeof trackOpeningAnswered>[1]);
	return capture.mock.calls;
};

describe("opening_answered", () => {
	it("says where the question came from, never which it was", () => {
		expect(sent({ _id: "s1" })).toEqual([
			["opening_answered", { source: "picked" }],
		]);
	});

	it("sends nothing for a crisis, or a session not known to be clear of one", () => {
		expect(sent({ safeguardLevel: "crisis" })).toEqual([]);
		expect(sent({ escalationTriggered: true })).toEqual([]);
		expect(sent({ safeguardLevel: undefined })).toEqual([]);
	});

	it("sends nothing for a session with no opening stored", () => {
		expect(sent({ opening: undefined })).toEqual([]);
	});

	it("never takes the mirror down when a capture fails", () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		const capture = () => {
			throw new Error("no PostHog");
		};
		expect(() =>
			trackOpeningAnswered({ capture }, calm as never)
		).not.toThrow();
	});
});
