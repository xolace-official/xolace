import { addBreadcrumb } from "@sentry/react-native";
import { posthog } from "@/config/posthog";
import { launchTimes } from "@/lib/launch-steps";
import { type HoldReason, LAUNCH_TIMING } from "./launch-model";

export function useLaunchReports() {
	return {
		coverTimedOut: (holds: readonly HoldReason[]) => {
			const data = {
				...launchTimes(),
				holds: [...holds],
				max_cover_ms: LAUNCH_TIMING.maxCoverMs,
			};
			posthog.capture("launch_cover_timeout", data);
			addBreadcrumb({
				category: "launch.cover",
				data,
				level: "warning",
				message: "launch cover timed out",
			});
		},
	};
}
