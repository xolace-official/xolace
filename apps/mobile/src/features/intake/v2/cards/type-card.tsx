import { ScrollView, TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { BODY_MAX_SCALE } from "@/design/type";
import { InkButton } from "@/features/intake/v2/cards/ink-button";
import { INTAKE_COPY } from "@/features/intake/v2/copy";
import {
	ANSWER_MAX_CHARS,
	type ListenFailure,
} from "@/features/intake/v2/machine";
import { selectionColors } from "@/features/intake/v2/selection";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColors } from "@/lib/use-token-color";

const COPY = INTAKE_COPY.type;
const MIC = { android: "mic", ios: "mic.fill" } as const;
const MIC_SIZE = 22;

interface Props {
	draft: string;
	listenFailed: ListenFailure | null;
	onChange: (text: string) => void;
	onSend: () => void;
	/** Null once the mic can't be used. */
	onTalk: (() => void) | null;
	tight: boolean;
}

/** The same card they would talk onto, short enough to sit above the keyboard. */
export function TypeCard({
	draft,
	listenFailed,
	onChange,
	onSend,
	onTalk,
	tight,
}: Props) {
	const [ink, ink2, wash] = useTokenColors([
		"intake-ink",
		"intake-ink-2",
		"intake-selection",
	]);
	const empty = draft.trim().length === 0;
	return (
		<View className={cn("flex-1 px-3.5 pb-3.5", tight ? "pt-4" : "pt-6")}>
			{/* Gives way to the answer where the keyboard and large text leave little room. */}
			<ScrollView
				alwaysBounceVertical={false}
				className="shrink grow-0"
				keyboardShouldPersistTaps="always"
				showsVerticalScrollIndicator={false}
			>
				<AppText
					accessibilityLiveRegion="polite"
					accessibilityRole="header"
					className="px-[14px] text-intake-ink"
					variant="headline"
				>
					{listenFailed && empty
						? COPY.failures[listenFailed]
						: INTAKE_COPY.ask.question}
				</AppText>
			</ScrollView>
			<TextInput
				{...selectionColors(ink, wash)}
				accessibilityLabel={COPY.field}
				autoFocus
				className={cn(
					tight ? "mt-1 mb-2" : "mt-2 mb-3",
					"min-h-[60px] shrink-0 grow basis-0 px-[14px] font-medium text-[22px] text-intake-ink leading-[30px]"
				)}
				maxFontSizeMultiplier={BODY_MAX_SCALE}
				maxLength={ANSWER_MAX_CHARS}
				multiline
				onChangeText={onChange}
				placeholder={COPY.placeholder}
				placeholderTextColor={ink2}
				testID="intake-answer"
				textAlignVertical="top"
				value={draft}
			/>
			<View className="flex-row gap-3">
				{onTalk ? (
					<PressScale
						accessibilityLabel={COPY.talk}
						className="size-[58px] items-center justify-center rounded-full border border-intake-pill-edge bg-intake-pill"
						haptic={playSoftPress}
						onPress={onTalk}
					>
						<Icon color={ink} name={MIC} size={MIC_SIZE} />
					</PressScale>
				) : null}
				<InkButton
					className="flex-1"
					disabled={empty}
					label={COPY.send}
					onPress={onSend}
					testID="intake-send"
				/>
			</View>
		</View>
	);
}
