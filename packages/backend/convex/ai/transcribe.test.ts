import { afterEach, describe, expect, it, vi } from "vitest";
import { transcribeAudio } from "./transcribe";

const AUDIO = new ArrayBuffer(8);

function mockFetch(impl: () => Promise<Response>) {
	const spy = vi.fn(impl);
	vi.stubGlobal("fetch", spy);
	vi.spyOn(console, "error").mockImplementation(() => {});
	return spy;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("transcribeAudio", () => {
	it("posts the audio to Scribe v2 and returns the trimmed transcript", async () => {
		mockFetch(async () => Response.json({ text: "  hello there \n" }));
		expect(await transcribeAudio("key", AUDIO)).toEqual({
			taggedText: "hello there",
			text: "hello there",
		});
	});

	it("returns empty strings when Scribe heard nothing", async () => {
		mockFetch(async () => Response.json({}));
		expect(await transcribeAudio("key", AUDIO)).toEqual({
			taggedText: "",
			text: "",
		});
	});

	it.each([
		["[sighs] I'm tired.", "I'm tired."],
		["tired [sighs] [laughs]  [clears throat] okay", "tired okay"],
		["no tags here", "no tags here"],
	])("strips sound tags from %j", async (scribe, clean) => {
		mockFetch(async () => Response.json({ text: scribe }));
		expect(await transcribeAudio("key", AUDIO)).toEqual({
			taggedText: scribe,
			text: clean,
		});
	});

	it("returns null on a non-2xx response", async () => {
		mockFetch(async () => new Response("nope", { status: 500 }));
		expect(await transcribeAudio("key", AUDIO)).toBeNull();
	});

	it("returns null when the request fails or times out", async () => {
		mockFetch(async () => {
			throw Object.assign(new Error("aborted"), { name: "AbortError" });
		});
		expect(await transcribeAudio("key", AUDIO)).toBeNull();
	});
});
