import { describe, expect, it } from "vitest";
import { buildVentAcknowledgePrompt } from "./ventAcknowledge";

const TRANSCRIPT =
	"I don't even know where to start today, it's just been a lot.";
const PROFILE =
	"Recurring themes: overwork, self-doubt\nRecent trajectory: gradually lighter";

describe("buildVentAcknowledgePrompt", () => {
	it("appends the attunement guard line and profile text when a profile is present", () => {
		const { system } = buildVentAcknowledgePrompt(TRANSCRIPT, PROFILE);
		expect(system).toContain(
			"What you know about this person may shape your warmth and word choice."
		);
		expect(system).toContain(
			"NEVER reference past sessions, name specifics, or imply you've been tracking them. Stay in this moment."
		);
		expect(system).toContain(PROFILE);
	});
});
