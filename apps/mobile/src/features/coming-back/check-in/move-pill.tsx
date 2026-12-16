import { Presets } from "react-native-pulsar";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColors } from "@/lib/use-token-color";
import { useCheckIn } from "../check-in-data";
import { CHECK_IN } from "../copy";

const GLYPH = 14;
const LABEL = { fontSize: 14 } as const;

/**
 * It got moved (#1111), under an event's question: not a feeling, so not
 * one of the answer cards. It opens the day picker, and fades with the
 * question once an answer is picked.
 */
export function MovePill() {
	const { state, actions } = useCheckIn();
	const [muted] = useTokenColors(["muted"]);
	const move = state.move;
	if (!move) {
		return null;
	}
	const answered = state.picked !== null;
	return (
		<PressScale
			accessibilityHint={CHECK_IN.move.a11y}
			accessibilityLabel={move.label}
			className="mt-3.5 flex-row items-center gap-1.5 self-start rounded-full bg-foreground/6 px-3.5 py-2"
			disabled={answered || move.saving}
			haptic={Presets.System.selection}
			onPress={actions.openMove}
			testID="check-in-answer-moved"
		>
			<Icon
				color={muted ?? ""}
				name={{ android: "event", ios: "calendar" }}
				size={GLYPH}
			/>
			<AppText color="muted" style={LABEL} variant="callout" weight="semibold">
				{move.label}
			</AppText>
		</PressScale>
	);
}
