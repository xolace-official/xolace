import { describe, expect, it } from "vitest";
import { type BindTrack, type BindUnderstanding, bindTwig } from "./bind";

const u = (over: Partial<BindUnderstanding> = {}): BindUnderstanding => ({
	primaryEmotion: "anxiety",
	suggestedSpecialty: undefined,
	thematicTags: [],
	...over,
});

const bind = (
	actionType: string,
	tracks: BindTrack[],
	over?: Partial<BindUnderstanding>
) => bindTwig(actionType, u(over), tracks);

describe("bindTwig", () => {
	it("a catalogued try-this twig binds without content; an uncatalogued one never binds (#567)", () => {
		expect(bind("try_brisk_walk", [])).toEqual({ exercise: "try_brisk_walk" });
		expect(bind("try_quit_your_job", [])).toBeNull();
	});
});
