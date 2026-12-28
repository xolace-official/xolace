import { PressableFeedback } from "heroui-native";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { SymbolView } from "@/components/shared/symbol-view";
import { formatTime } from "@/lib/format-time";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { useDemoListen } from "./use-demo-listen";

const STOP_ICON = { android: "stop", ios: "stop.fill", web: "stop" } as const;
const STOP_ICON_SIZE = 22;

interface Props {
	onDone: (transcript: string) => void;
	onUnavailable: () => void;
}

export function DemoListen({ onDone, onUnavailable }: Props) {
	const take = useDemoListen({ onDone, onUnavailable });
	const ember = useTokenColor("ember");

	return (
		<View className="items-center gap-3 px-5 pt-2">
			<AppText
				accessibilityLiveRegion="polite"
				className="min-h-12 self-stretch text-center font-[Poppins-Regular] text-[17px] text-foreground leading-6"
				ellipsizeMode="head"
				numberOfLines={3}
			>
				{take.transcript || (
					<AppText className="text-muted">
						Go ahead, I&apos;m listening.
					</AppText>
				)}
			</AppText>
			<AppText className="font-[Poppins-SemiBold] text-[13px] text-ember uppercase tracking-[1px]">
				{take.listening
					? `Listening · ${formatTime(take.seconds)}`
					: "Getting ready…"}
			</AppText>
			<PressableFeedback
				accessibilityLabel="Done talking"
				accessibilityRole="button"
				className="size-[68px] items-center justify-center rounded-full border-2 border-ember bg-surface"
				isDisabled={take.stopping}
				onPress={() => {
					playSoftPress();
					take.stop();
				}}
			>
				<SymbolView name={STOP_ICON} size={STOP_ICON_SIZE} tintColor={ember} />
			</PressableFeedback>
		</View>
	);
}
