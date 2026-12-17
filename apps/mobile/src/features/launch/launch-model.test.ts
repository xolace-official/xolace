import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NATIVE_SPLASH } from "../../../native-splash";
import {
	COVER_CLASS,
	coverMayLeave,
	type HoldReason,
	initialLaunch,
	type LaunchState,
	launchStep,
} from "./launch-model";

const SPLASH_PLUGIN_ENTRY = /"expo-splash-screen",\s*NATIVE_SPLASH\]/;

const ROOT = join(import.meta.dirname, "../../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function splash() {
	expect(read("app.config.ts")).toMatch(SPLASH_PLUGIN_ENTRY);
	return NATIVE_SPLASH;
}

const launchToken = (scheme: string) =>
	read("src/global.css")
		.match(new RegExp(`--color-launch-${scheme}:\\s*(#[0-9a-f]{6})`, "i"))?.[1]
		?.toUpperCase();

const defaultBackgrounds = () =>
	[
		...read("src/themes/themes.generated.css").matchAll(
			/--background:\s*(#[0-9a-f]{6})/gi
		),
	]
		.slice(0, 2)
		.map((m) => m[1]?.toUpperCase());

describe("the launch cover matches the native splash", () => {
	it("draws the cover in the splash's colours, which are the Default theme's backgrounds", () => {
		const s = splash();
		const [light, dark] = defaultBackgrounds();
		expect(s.backgroundColor.toUpperCase()).toBe(light);
		expect(s.dark.backgroundColor.toUpperCase()).toBe(dark);
		expect(launchToken("light")).toBe(light);
		expect(launchToken("dark")).toBe(dark);
		expect(COVER_CLASS).toEqual({
			dark: "bg-launch-dark",
			light: "bg-launch-light",
		});
	});
});

const up = (holds: HoldReason[] = []): LaunchState => ({
	...initialLaunch("dark"),
	holds,
});

describe("launchStep", () => {
	it("counts holds while the cover is up, and releases one at a time", () => {
		const held = launchStep(
			launchStep(up(), { reason: "gate", type: "hold" }),
			{
				reason: "gate",
				type: "hold",
			}
		);
		expect(held.holds).toEqual(["gate", "gate"]);
		const once = launchStep(held, { reason: "gate", type: "release" });
		expect(once.holds).toEqual(["gate"]);
	});

	it("takes no hold once the cover is leaving or gone: a step shows its own loading", () => {
		for (const phase of ["exiting", "gone"] as const) {
			const state = { ...up(), phase };
			expect(launchStep(state, { reason: "bootstrap", type: "hold" })).toBe(
				state
			);
		}
	});

	it("leaves once, then is gone once it has faded", () => {
		const leaving = launchStep(up(), { type: "leave" });
		expect(leaving.phase).toBe("exiting");
		expect(launchStep(leaving, { type: "leave" })).toBe(leaving);
		expect(launchStep(leaving, { type: "done" }).phase).toBe("gone");
	});
});

describe("coverMayLeave", () => {
	it("leaves when nothing holds it", () => {
		expect(coverMayLeave([], false)).toBe(true);
	});

	it("waits while anything holds it", () => {
		expect(coverMayLeave(["gate"], false)).toBe(false);
	});

	it("leaves anyway once it has been up for maxCoverMs", () => {
		expect(coverMayLeave(["gate", "bootstrap"], true)).toBe(true);
	});
});
