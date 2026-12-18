import { afterEach, describe, expect, it, vi } from "vitest";
import { transcribeAudio } from "./transcribe";

const AUDIO = new ArrayBuffer(8);

function mockFetch(impl: () => Promise<Response>) {
	const spy = vi.fn(impl);
	vi.stubGlobal("fetch", spy);
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	return spy;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("transcribeAudio", () => {
	it.each([["tired [sighs] [laughs]  [clears throat] okay", "tired okay"]])(
		"strips sound tags from %j",
		async (scribe, clean) => {
			mockFetch(async () => Response.json({ text: scribe }));
			expect(await transcribeAudio("key", AUDIO)).toEqual({
				taggedText: scribe,
				text: clean,
			});
		}
	);

	it("returns null when the request fails or times out", async () => {
		mockFetch(() =>
			Promise.reject(
				Object.assign(new Error("aborted"), { name: "AbortError" })
			)
		);
		expect(await transcribeAudio("key", AUDIO)).toBeNull();
	});
});
