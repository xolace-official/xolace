import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { type FirstRun, FirstRunProvider } from "../first-run-data";
import { FirstRunScreen } from "../first-run-screen";
import type { SignInOutcome } from "../use-sign-in";

const noop = () => undefined;

interface Props {
	after?: number;
	outcome?: SignInOutcome;
	reduced?: boolean;
	revealed?: boolean;
	scene?: FirstRun["state"]["scene"];
	start?: FirstRun["state"]["start"];
}

export function FixtureFirstRun({
	start = "landing",
	reduced,
	revealed = true,
	scene,
	outcome,
	after = 1200,
}: Props) {
	const osReduced = useEffectiveReducedMotion();
	const value: FirstRun = {
		actions: {
			leaveLanding: noop,
			seated: noop,
			signIn: () =>
				new Promise((resolve) => {
					if (outcome) {
						setTimeout(() => resolve(outcome), after);
					}
				}),
		},
		state: {
			ready: revealed,
			reduced: reduced ?? osReduced,
			scene,
			sessionHeld: true,
			start,
		},
	};
	return (
		<FirstRunProvider value={value}>
			<FirstRunScreen />
		</FirstRunProvider>
	);
}
