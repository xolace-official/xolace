import { TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { InkButton } from "@/features/intake/v2/cards/ink-button";
import { INTAKE_COPY } from "@/features/intake/v2/copy";
import {
	ANSWER_MAX_CHARS,
	type ListenFailure,
} from "@/features/intake/v2/machine";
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
}

/** The same card they would talk onto, short enough to sit above the keyboard. */
export function TypeCard({
	draft,
	listenFailed,
	onChange,
	onSend,
	onTalk,
}: Props) {
	const [ink, ink2] = useTokenColors(["intake-ink", "intake-ink-2"]);
	const empty = draft.trim().length === 0;
	return (
		<View className="flex-1 px-3.5 pt-6 pb-3.5">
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
			<TextInput
				accessibilityLabel={COPY.field}
				autoFocus
				className="mt-2 mb-3 flex-1 px-[14px] font-medium text-[22px] text-intake-ink leading-[30px]"
				cursorColor={ink}
				maxLength={ANSWER_MAX_CHARS}
				multiline
				onChangeText={onChange}
				placeholder={COPY.placeholder}
				placeholderTextColor={ink2}
				selectionColor={ink}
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
