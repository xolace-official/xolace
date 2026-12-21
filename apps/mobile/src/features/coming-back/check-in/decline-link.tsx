import { Presets } from "react-native-pulsar";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { useCheckIn } from "../check-in-data";
import { CHECK_IN } from "../copy";

const LABEL = { fontSize: 14 } as const;

/**
 * Don't check in about this (#1249), under a moment's question: Xolace's
 * guess, turned off from where it shows. Quiet, since most will answer.
 */
export function DeclineLink() {
	const { state, actions } = useCheckIn();
	if (!state.declinable) {
		return null;
	}
	return (
		<PressScale
			accessibilityHint={CHECK_IN.decline.a11y}
			accessibilityLabel={CHECK_IN.decline.label}
			accessibilityRole="button"
			className="mt-3 self-start py-1"
			haptic={Presets.System.selection}
			onPress={actions.decline}
			testID="check-in-decline"
		>
			<AppText color="muted" style={LABEL} variant="callout">
				{CHECK_IN.decline.label}
			</AppText>
		</PressScale>
	);
}
