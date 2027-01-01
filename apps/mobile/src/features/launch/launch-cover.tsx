import { useObserve } from "expo-observe";
import { hideAsync } from "expo-splash-screen";
import { useEffect, useEffectEvent } from "react";
import { launchTimes } from "@/lib/launch-steps";
import { useOSReducedMotion } from "@/lib/motion/os-reduced-motion";
import { releaseNativeAppearance } from "@/lib/native-appearance";
import { Cover } from "./dots/cover";
import { runCoverClock } from "./launch-clock";
import type { HoldReason } from "./launch-model";
import { useLaunch } from "./launch-store";
import { useLaunchReports } from "./use-launch-reports";

export function LaunchCover() {
	const run = useLaunch((s) => s.run);
	const gone = useLaunch((s) => s.phase === "gone");
	return (
		<>
			{/* Outlives the cover: a launch that timed out is interactive when its holds clear. */}
			<CoverClock key={`clock-${run}`} />
			{gone ? null : <Cover key={`cover-${run}`} onShown={hideNativeSplash} />}
		</>
	);
}

let nativeHidden = false;
function hideNativeSplash() {
	if (nativeHidden) {
		return;
	}
	nativeHidden = true;
	hideAsync().catch(() => undefined);
}

function CoverClock() {
	const { markInteractive } = useObserve();
	const reports = useLaunchReports();
	const reduced = useOSReducedMotion();
	const timedOut = useEffectEvent((holds: readonly HoldReason[]) =>
		reports.coverTimedOut(holds)
	);
	const interactive = useEffectEvent((coverTimedOut: boolean) =>
		markInteractive({ params: { ...launchTimes(), coverTimedOut } })
	);
	const leave = useEffectEvent(() => useLaunch.getState().leave(reduced));
	// biome-ignore lint/plugin/no-unreasoned-effect: runs the launch cover's clock (native splash, timers, store) for this launch (a dev replay remounts it).
	useEffect(
		() =>
			runCoverClock(useLaunch, {
				hideNativeSplash,
				interactive,
				leave: () => leave(),
				releaseNativeAppearance,
				timedOut,
			}),
		[]
	);
	return null;
}
