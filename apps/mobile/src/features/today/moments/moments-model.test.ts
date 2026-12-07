import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import { momentView } from "./moments-model";

type Row = Parameters<typeof momentView>[0];

const row = (over: Partial<Row>): Row => ({
	_id: "s1" as Id<"sessions">,
	confirmationState: null,
	createdAt: 0,
	entryType: "open_prompt",
	granularLabel: null,
	hasMirrorAudio: false,
	mirrorText: "",
	pathChosen: null,
	primaryEmotion: null,
	toneUsed: null,
	...over,
});

describe("momentView", () => {
	it("names the finer label first, then the primary emotion", () => {
		expect(
			momentView(row({ granularLabel: "self-doubt", primaryEmotion: "fear" }))
				.emotion
		).toBe("self-doubt");
		expect(momentView(row({ primaryEmotion: "fear" })).emotion).toBe("fear");
		expect(momentView(row({})).emotion).toBeNull();
	});
});
