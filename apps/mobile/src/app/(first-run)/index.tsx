import { FirstRunData } from "@/features/first-run/first-run-data";
import { FirstRunScreen } from "@/features/first-run/first-run-screen";
import {
	useLaunchLanding,
	useLaunchRevealed,
} from "@/features/launch/launch-store";

const LANDING = { kind: "first-run" } as const;

export default function FirstRun() {
	useLaunchLanding(LANDING);
	return (
		<FirstRunData ready={useLaunchRevealed()}>
			<FirstRunScreen />
		</FirstRunData>
	);
}
