import { describe, expect, it } from "vitest";
import { withoutTags } from "@/features/talk/spoken-words";

const chunk = (text: string, step = 50) => ({
	char_durations_ms: [...text].map(() => step),
	char_start_times_ms: [...text].map((_, i) => i * step),
	chars: [...text],
});

describe("withoutTags", () => {
	const shown = (...chunks: string[]) => {
		const state = { inTag: false, space: true };
		return chunks
			.map((c) => withoutTags(chunk(c), state).chars.join(""))
			.join("");
	};

	it("drops the audio tags the voice performs, so they're never shown", () => {
		expect(shown("[slow] Take your time. [sighs] Yeah.")).toBe(
			"Take your time. Yeah."
		);
	});

	it("drops a tag split across chunks", () => {
		expect(shown("Okay. [sl", "ow] Take your time.")).toBe(
			"Okay. Take your time."
		);
	});
});
