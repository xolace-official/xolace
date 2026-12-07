import { describe, expect, it } from "vitest";
import {
	MIRROR_FREE,
	MIRROR_FREE_SAGE,
} from "@/features/settings/mirror/dev/fixtures";
import {
	orbTap,
	shownTone,
	shownVoice,
	toneTap,
} from "@/features/settings/mirror/mirror-model";

describe("entitlement", () => {
	it("shows what the server does off Plus: Adaptive for Witnessed, Auto for a voice", () => {
		expect(shownTone("witnessed", "free")).toBe("adaptive");
		expect(shownTone("witnessed", "loading")).toBe("witnessed");
		expect(shownTone("poetic", "free")).toBe("poetic");
		expect(shownVoice("sage", "free")).toBe("auto");
		expect(shownVoice("sage", "plus")).toBe("sage");
	});
});

describe("toneTap", () => {
	it("chooses a tone, and does nothing on the chosen one", () => {
		expect(toneTap("poetic", "gentle", "free")).toBe("choose");
		expect(toneTap("gentle", "gentle", "plus")).toBe("none");
		expect(toneTap("witnessed", "gentle", "plus")).toBe("choose");
	});

	it("compares with the saved tone: a lapsed Witnessed is replaced by tapping Adaptive", () => {
		expect(toneTap("adaptive", "witnessed", "free")).toBe("choose");
		expect(toneTap("adaptive", "adaptive", "free")).toBe("none");
	});

	it("only shows Witnessed off Plus, and waits while Plus loads", () => {
		expect(toneTap("witnessed", "gentle", "free")).toBe("peek");
		expect(toneTap("witnessed", "gentle", "loading")).toBe("wait");
	});
});

describe("orbTap", () => {
	const plus = {
		playing: null,
		plus: "plus" as const,
		saved: { voice: "auto" as const },
		voice: "auto" as const,
	};

	it("Plus: a new voice is chosen and played", () => {
		expect(orbTap("wren", plus)).toEqual({
			choose: "wren",
			focus: null,
			preview: { play: "wren" },
		});
	});

	it("free: Auto replaces a lapsed subscriber's saved voice, shown as Auto", () => {
		const lapsed = {
			...MIRROR_FREE,
			saved: { tone: "poetic" as const, voice: "sage" as const },
		};
		expect(orbTap("auto", lapsed).choose).toBe("auto");
		expect(orbTap("auto", MIRROR_FREE).choose).toBeNull();
	});

	it("free: a named voice only plays, and the line describes it", () => {
		expect(orbTap("sage", MIRROR_FREE)).toEqual({
			choose: null,
			focus: "sage",
			preview: { play: "sage" },
		});
		expect(orbTap("sage", MIRROR_FREE_SAGE).preview).toBe("stop");
	});
});
