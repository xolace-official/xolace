import { type Href, router } from "expo-router";
import { Uniwind } from "uniwind";
import { findVariant } from "@/design/themes";
import type { HoldReason, LaunchLanding } from "@/features/launch/launch-model";
import { useLaunch } from "@/features/launch/launch-store";
import { looseDrift } from "@/lib/loose-dots/loose-drift";

export interface LaunchReplay {
	holdMs: number;
	/** For a dev screen, whose route can't say it itself. */
	landing?: LaunchLanding;
	reason: HoldReason;
	under?: { dismissTo: Href } | { replace: Href };
}

export function replayLaunch({
	reason,
	holdMs,
	landing,
	under,
}: LaunchReplay): void {
	const launch = useLaunch.getState();
	looseDrift.set(0);
	launch.replay(findVariant(Uniwind.currentTheme)?.base ?? "light");
	const release = launch.hold(reason);
	if (landing) {
		launch.land(landing);
	}
	if (under && "dismissTo" in under) {
		router.dismissTo(under.dismissTo);
	} else if (under) {
		router.replace(under.replace);
	}
	setTimeout(release, holdMs);
}
