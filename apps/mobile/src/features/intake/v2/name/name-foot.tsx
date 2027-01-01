import { KeyboardStickyView } from "react-native-keyboard-controller";
import Animated, { FadeOut } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { INTAKE_COPY } from "@/features/intake/v2/copy";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import { useTokenColor } from "@/lib/use-token-color";

const SHUFFLE = { android: "shuffle", ios: "shuffle" } as const;
const SHUFFLE_SIZE = 20;
const GONE_MS = 180;
export const NAME_SIDE = 24;

interface Props {
	disabled: boolean;
	/** Room kept under the buttons while the keyboard is down. */
	foot: number;
	label: string;
	onKeep: () => void;
	/** Null while they write their own. */
	onShuffle: (() => void) | null;
}

/** Another name, or keep this one. Rides up on the keyboard. */
export function NameFoot({ disabled, foot, label, onKeep, onShuffle }: Props) {
	const ink = useTokenColor("intake-photo-ink");
	return (
		<KeyboardStickyView offset={{ closed: 0, opened: foot - KEYBOARD_GAP }}>
			<Animated.View
				className="flex-row gap-3"
				exiting={FadeOut.duration(GONE_MS).reduceMotion(
					PLAY_AS_CHOSEN.reduceMotion
				)}
				style={{ paddingBottom: foot, paddingHorizontal: NAME_SIDE }}
			>
				{onShuffle ? (
					<PressScale
						accessibilityLabel={INTAKE_COPY.name.shuffle}
						className="size-[58px] items-center justify-center rounded-full bg-intake-photo-glass"
						haptic={playSoftPress}
						onPress={onShuffle}
					>
						<Icon color={ink} name={SHUFFLE} size={SHUFFLE_SIZE} />
					</PressScale>
				) : null}
				<PressScale
					accessibilityState={{ disabled }}
					card
					className={cn(
						"min-h-[58px] flex-1 items-center justify-center rounded-full bg-intake-photo-ink px-5",
						disabled && "opacity-45"
					)}
					disabled={disabled}
					haptic={playSoftPress}
					onPress={onKeep}
					testID="intake-keep-name"
				>
					<AppText
						center
						className="text-intake-ink"
						numberOfLines={1}
						variant="body"
						weight="semibold"
					>
						{label}
					</AppText>
				</PressScale>
			</Animated.View>
		</KeyboardStickyView>
	);
}
