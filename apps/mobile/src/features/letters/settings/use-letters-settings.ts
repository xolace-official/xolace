import { captureException } from "@sentry/react-native";
import type { ComposedSwitch } from "@/lib/convex/use-push-switch";
import { useLettersCalls, useLettersStatus } from "../use-letters-data";

type LettersSwitch = ComposedSwitch;

const report = (error: unknown) => captureException(error);

export function useReceiveLetters(): LettersSwitch {
	const status = useLettersStatus();
	const calls = useLettersCalls();
	if (status === undefined) {
		return null;
	}
	return {
		on: status.optIn === "yes",
		set: (on) => {
			calls.setOptIn(on ? "yes" : "no").catch(report);
		},
	};
}
