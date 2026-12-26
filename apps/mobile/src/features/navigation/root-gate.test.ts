import { describe, expect, it } from "vitest";
import {
	isGroupOpen,
	ROOT_GROUPS,
	type RootGateInput,
	rootGate,
} from "@/features/navigation/root-gate";

const SIGNED_OUT: RootGateInput = {
	authenticated: false,
	authLoading: false,
	cantReachXolace: false,
	clerkSignedIn: false,
	onboardingComplete: undefined,
	readingHelp: false,
	readingUpdateHelp: false,
	seatHeld: false,
	updateRequired: false,
};
const SIGNED_IN = { ...SIGNED_OUT, authenticated: true };

function* everyInput(): Generator<RootGateInput> {
	for (const clerkSignedIn of [true, false]) {
		for (const authLoading of [true, false]) {
			for (const authenticated of [true, false]) {
				for (const seatHeld of [true, false]) {
					for (const onboardingComplete of [true, false, undefined]) {
						for (const cantReachXolace of [true, false]) {
							for (const readingHelp of [true, false]) {
								for (const updateRequired of [true, false]) {
									for (const readingUpdateHelp of [true, false]) {
										yield {
											authenticated,
											authLoading,
											cantReachXolace,
											clerkSignedIn,
											onboardingComplete,
											readingHelp,
											readingUpdateHelp,
											seatHeld,
											updateRequired,
										};
									}
								}
							}
						}
					}
				}
			}
		}
	}
}

describe("rootGate", () => {
	it("stops waiting for the token once Xolace can't be reached", () => {
		const cut = { cantReachXolace: true };
		expect(rootGate({ ...SIGNED_IN, ...cut, authLoading: true })).toBe(
			"(cant-reach)"
		);
		expect(rootGate({ ...SIGNED_OUT, ...cut, authLoading: true })).toBe(
			"(cant-reach)"
		);
		expect(rootGate({ ...SIGNED_IN, ...cut })).toBe("(cant-reach)");
	});

	it("keeps crisis resources open from the message even once Xolace is back", () => {
		const back = { ...SIGNED_IN, onboardingComplete: true, readingHelp: true };
		expect(rootGate(back)).toBe("(cant-reach)");
		expect(rootGate({ ...back, readingHelp: false })).toBe("(protected)");
	});

	it("treats a Clerk session Convex hasn't accepted as signed out", () => {
		expect(
			rootGate({ ...SIGNED_OUT, clerkSignedIn: true, onboardingComplete: true })
		).toBe("(first-run)");
	});

	it("never shows first run to someone signed in because Xolace can't be reached", () => {
		const offline = { ...SIGNED_OUT, cantReachXolace: true };
		expect(rootGate({ ...offline, clerkSignedIn: true })).toBe("(cant-reach)");
		// Someone signed out has their way in, connection or not.
		expect(rootGate(offline)).toBe("(first-run)");
	});

	it("waits for the gate query once signed in, rather than guess a group", () => {
		expect(rootGate(SIGNED_IN)).toBe("loading");
	});

	it("lets an onboarded account straight in, even on a new device", () => {
		expect(rootGate({ ...SIGNED_IN, onboardingComplete: true })).toBe(
			"(protected)"
		);
	});

	it("never opens intake or the app for someone signed out", () => {
		for (const input of everyInput()) {
			if (!input.authenticated) {
				expect([
					"loading",
					"(first-run)",
					"(cant-reach)",
					"(update-required)",
				]).toContain(rootGate(input));
			}
		}
	});

	it("opens the app only once Convex has settled on an onboarded account", () => {
		for (const input of everyInput()) {
			if (rootGate(input) === "(protected)") {
				expect(input).toMatchObject({
					authenticated: true,
					authLoading: false,
					onboardingComplete: true,
				});
			}
		}
	});

	it("opens only the update screen for an app below the minimum, signed in or out", () => {
		for (const input of everyInput()) {
			if (input.updateRequired && !input.readingHelp) {
				expect(rootGate(input)).toBe("(update-required)");
			}
			if (!(input.updateRequired || input.readingUpdateHelp)) {
				expect(rootGate(input)).not.toBe("(update-required)");
			}
		}
	});

	it("keeps crisis resources open from the update screen once it's no longer required", () => {
		for (const input of everyInput()) {
			if (input.readingUpdateHelp && !input.readingHelp) {
				expect(rootGate({ ...input, updateRequired: false })).toBe(
					"(update-required)"
				);
			}
		}
	});

	it("never pulls open crisis resources away for the update screen", () => {
		expect(
			rootGate({ ...SIGNED_IN, readingHelp: true, updateRequired: true })
		).toBe("(cant-reach)");
	});

	it("opens exactly one group, or none while loading, for every input", () => {
		for (const input of everyInput()) {
			const gate = rootGate(input);
			const open = ROOT_GROUPS.filter((group) => isGroupOpen(gate, group));
			expect(open).toHaveLength(gate === "loading" ? 0 : 1);
		}
	});
});
