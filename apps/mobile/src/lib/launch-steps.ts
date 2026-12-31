import { isDevice } from "expo-device";
import { useEffect } from "react";

/**
 * What a launch waits for, each timed when it is really done. A hold that gave up (Today's runs
 * out after 2.5 s) times nothing, so a launch reported without a step left before it was done.
 */
export type LaunchStep =
	| "fonts"
	| "clerk"
	| "convex_auth"
	| "context"
	| "gate"
	| "app_lock"
	| "store_customer"
	| "today";

type StepTimes = Partial<Record<`${LaunchStep}_ms`, number>>;

/** When this module first ran, just after the JS bundle loaded: the native start isn't in it. */
const startedAt = performance.now();
const times: StepTimes = {};

const sinceStart = () => Math.round(performance.now() - startedAt);

function timeStep(step: LaunchStep): void {
	times[`${step}_ms`] ??= sinceStart();
}

/** Times `step` the first time `done` is true in this launch. */
export function useLaunchStep(step: LaunchStep, done: boolean): void {
	// biome-ignore lint/plugin/no-unreasoned-effect: records when a launch step is done, for the launch reports.
	useEffect(() => {
		if (done) {
			timeStep(step);
		}
	}, [done, step]);
}

/** The steps done so far, in ms, and whether this is a simulator, whose times say nothing. */
export const launchTimes = () => ({
	...times,
	reported_ms: sinceStart(),
	simulator: !isDevice,
});
