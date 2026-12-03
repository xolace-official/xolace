import { ActivityIndicator } from "react-native";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { LinearGradient } from "@/components/shared/styled";
import { useTokenColor, useTokenColors } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";

const SIZE = 44;
const GLYPH = 0.4;
const DIMMED = 0.35;
const START = { x: 0.1, y: 0 };
const END = { x: 0.9, y: 1 };

/** Generate: the composer's one committing action. */
export function MakeOrb({
	disabled,
	sending,
	onPress,
}: {
	disabled: boolean;
	sending: boolean;
	onPress: () => void;
}) {
	const [a, b] = useTokenColors(["accent", "browse-music"]);
	const ink = useTokenColor("accent-foreground");
	return (
		<PressScale
			accessibilityLabel={C.makeIt}
			accessibilityRole="button"
			accessibilityState={{ disabled: disabled || sending }}
			disabled={disabled || sending}
			onPress={onPress}
			style={{ opacity: disabled ? DIMMED : 1 }}
			testID="make-it"
		>
			<LinearGradient
				className="items-center justify-center"
				colors={[a, b]}
				end={END}
				start={START}
				style={{ borderRadius: SIZE / 2, height: SIZE, width: SIZE }}
			>
				{sending ? (
					<ActivityIndicator color={ink} />
				) : (
					<Icon
						color={ink}
						name={{ android: "arrow_upward", ios: "arrow.up" }}
						size={SIZE * GLYPH}
						weight="bold"
					/>
				)}
			</LinearGradient>
		</PressScale>
	);
}
