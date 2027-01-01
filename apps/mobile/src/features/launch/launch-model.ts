export type LaunchScheme = "light" | "dark";

export const COVER_CLASS: Record<LaunchScheme, string> = {
	dark: "bg-launch-dark",
	light: "bg-launch-light",
};

export const LAUNCH_TIMING = {
	exitMs: 420,
	maxCoverMs: 8000,
	nativeHideFallbackMs: 800,
	quietSpinnerAfterMs: 400,
	reducedExitMs: 200,
	settleMs: 80,
} as const;

/**
 * `cover`: up. `landing`: everything has loaded and the dots are on their way to the sky's
 * sun, the app still covered. `exiting`: the app shows through and takes touches.
 */
export type LaunchPhase = "cover" | "landing" | "exiting" | "gone";

/** The sun or the moon on the first screen, in points from the screen's top left. */
export interface SkyBody {
	/** The moon's shadow: how far it sits from the moon's middle. */
	cut?: { dx: number; dy: number };
	halo: string;
	haloR: number;
	inner: string;
	/** Where the light falls on it: a radial gradient, from its middle. */
	light: { dx: number; dy: number; reach: number; stop: number };
	outer: string;
	r: number;
	x: number;
	y: number;
}

/**
 * What the dots become, which the first screen's route says while it's the one in view:
 * its sun, or the first run's own dots. With neither, the cover fades.
 */
export type LaunchLanding =
	| { kind: "sky"; body: SkyBody }
	| { kind: "first-run" };

/** Crisis resources inside the root's `(cant-reach)` group: bundled, so they open offline. */
export const CANT_REACH_HELP_PATH = "/need-help";

export type HoldReason = "fonts" | "gate" | "bootstrap" | "today" | "app-lock";

export interface LaunchState {
	/** The landing the cover left with: a screen that changes later doesn't move it. */
	ending: LaunchLanding | null;
	holds: readonly HoldReason[];
	landing: LaunchLanding | null;
	phase: LaunchPhase;
	run: number;
	scheme: LaunchScheme;
}

export type LaunchEvent =
	| { type: "hold"; reason: HoldReason }
	| { type: "release"; reason: HoldReason }
	| { type: "land"; landing: LaunchLanding | null }
	| { type: "leave"; still: boolean }
	| { type: "reveal" }
	| { type: "done" }
	| { type: "replay"; scheme: LaunchScheme };

export const initialLaunch = (scheme: LaunchScheme): LaunchState => ({
	ending: null,
	holds: [],
	landing: null,
	phase: "cover",
	run: 0,
	scheme,
});

function without(
	holds: readonly HoldReason[],
	reason: HoldReason
): readonly HoldReason[] {
	const at = holds.indexOf(reason);
	return at === -1 ? holds : [...holds.slice(0, at), ...holds.slice(at + 1)];
}

export function launchStep(
	state: LaunchState,
	event: LaunchEvent
): LaunchState {
	switch (event.type) {
		case "hold":
			return state.phase === "cover"
				? { ...state, holds: [...state.holds, event.reason] }
				: state;
		case "release": {
			const holds = without(state.holds, event.reason);
			return holds === state.holds ? state : { ...state, holds };
		}
		case "land":
			return { ...state, landing: event.landing };
		case "leave": {
			if (state.phase !== "cover") {
				return state;
			}
			const ending = event.still ? null : state.landing;
			const phase = ending?.kind === "sky" ? "landing" : "exiting";
			return { ...state, ending, phase };
		}
		case "reveal":
			return state.phase === "landing" ? { ...state, phase: "exiting" } : state;
		case "done":
			return state.phase === "exiting" ? { ...state, phase: "gone" } : state;
		case "replay":
			return {
				...state,
				ending: null,
				phase: "cover",
				run: state.run + 1,
				scheme: event.scheme,
			};
		default:
			return state;
	}
}

export const coverMayLeave = (
	holds: readonly HoldReason[],
	timedOut: boolean
): boolean => holds.length === 0 || timedOut;

export const isRevealed = (phase: LaunchPhase): boolean =>
	phase === "exiting" || phase === "gone";
