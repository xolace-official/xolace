import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/native-appearance", () => ({ LAUNCH_PHONE_SCHEME: "light" }));

const launchGlobal = globalThis as { __xolaceLaunchLeft?: boolean };

async function boot() {
	vi.resetModules();
	launchGlobal.__xolaceLaunchLeft = undefined;
	const { useLaunch } = await import("./launch-store");
	return useLaunch;
}

describe("the launch store", () => {
	it("counts a release once, however often it's called", async () => {
		const useLaunch = await boot();
		const { hold } = useLaunch.getState();
		const first = hold("gate");
		hold("gate");
		first();
		first();
		expect(useLaunch.getState().holds).toEqual(["gate"]);
	});

	it("ignores a hold after the cover has left, but its release still clears a stale one", async () => {
		const useLaunch = await boot();
		const { hold, leave } = useLaunch.getState();
		hold("gate");
		leave();
		const late = hold("gate");
		expect(useLaunch.getState().holds).toEqual(["gate"]);
		late();
		expect(useLaunch.getState().holds).toEqual([]);
	});
});
