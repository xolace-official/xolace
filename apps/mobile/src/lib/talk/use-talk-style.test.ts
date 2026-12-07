import { describe, expect, it } from "vitest";
import { lookOf, TALK_LOOKS } from "@/lib/talk/talk-looks";
import { talkVoiceOf } from "@/lib/talk/use-talk-style";

describe("lookOf", () => {
	it("shows an unknown or unset look as the default", () => {
		expect(TALK_LOOKS).toContain(lookOf("aurora"));
		expect(lookOf("aurora")).toBe("xolace");
		expect(lookOf("toString")).toBe("xolace");
		expect(lookOf(undefined)).toBe("xolace");
	});
});

describe("talkVoiceOf", () => {
	it("skips a voice this build doesn't know", () => {
		expect(talkVoiceOf("juniper", "ash")).toBe("ash");
		expect(talkVoiceOf("juniper", "juniper")).toBe("vesper");
	});
});
