import { describe, expect, it } from "vitest";
import {
	coverMayLeave,
	initialLaunch,
	isRevealed,
	type LaunchLanding,
	launchStep,
	type SkyBody,
} from "./launch-model";

describe("coverMayLeave", () => {
	it("leaves anyway once it has been up for maxCoverMs", () => {
		expect(coverMayLeave(["gate", "bootstrap"], true)).toBe(true);
	});
});

describe("leaving", () => {
	const body: SkyBody = {
		halo: "",
		haloR: 1,
		inner: "",
		light: { dx: 0, dy: 0, reach: 1, stop: 1 },
		outer: "",
		r: 1,
		x: 150,
		y: 182,
	};
	const leave = (landing: LaunchLanding | null, still = false) =>
		launchStep(launchStep(initialLaunch("light"), { landing, type: "land" }), {
			still,
			type: "leave",
		});

	it("keeps the app covered until the dots are at Today's sun", () => {
		const landing = leave({ body, kind: "sky" });
		expect(isRevealed(landing.phase)).toBe(false);
		const opened = launchStep(landing, { type: "reveal" });
		expect(isRevealed(opened.phase)).toBe(true);
		expect(launchStep(opened, { type: "done" }).phase).toBe("gone");
	});

	it("starts the first run at once: its dots carry on from the cover's", () => {
		expect(isRevealed(leave({ kind: "first-run" }).phase)).toBe(true);
	});

	it("only fades when nothing says where to land, or under Reduce Motion", () => {
		expect(leave(null)).toMatchObject({ ending: null, phase: "exiting" });
		expect(leave({ body, kind: "sky" }, true)).toMatchObject({
			ending: null,
			phase: "exiting",
		});
	});

	it("finishes at the sun it set off for, whatever comes into view meanwhile", () => {
		const landing = leave({ body, kind: "sky" });
		const moved = launchStep(landing, { landing: null, type: "land" });
		expect(moved.ending).toEqual({ body, kind: "sky" });
	});
});
