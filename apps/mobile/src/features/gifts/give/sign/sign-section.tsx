import {
	GIFT_NAME_MAX_CHARS,
	GIFT_NOTE_MAX_CHARS,
} from "@xolace/backend/shared";
import { TextInput, View } from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { AppText } from "@/components/shared/app-text";
import { GIFTS_COPY } from "../../copy";
import { useGiveScreen } from "../give-data";

const C = GIFTS_COPY.give.sign;
const INPUT = "py-1 text-[17px] text-foreground";

/**
 * The name and note to sign the next gift with (#1026), both optional.
 * They're checked when a size is tapped, before the store sheet; a refusal
 * shows here until either is edited.
 */
export function SignSection() {
	const { state, actions } = useGiveScreen();
	const { sign } = state;
	return (
		<View className="pb-4">
			<SectionTitle>{C.title}</SectionTitle>
			<SettingsCard>
				<View className="gap-1 border-foreground/10 border-b px-4 py-3">
					<AppText color="subtle" variant="footnote" weight="semibold">
						{C.name}
					</AppText>
					<TextInput
						accessibilityLabel={C.name}
						autoComplete="name"
						className={INPUT}
						editable={!sign.locked}
						maxLength={GIFT_NAME_MAX_CHARS}
						onChangeText={actions.setName}
						onSubmitEditing={() => KeyboardController.setFocusTo("next")}
						placeholder={C.namePlaceholder}
						placeholderTextColorClassName="accent-foreground/30"
						returnKeyType="next"
						submitBehavior="submit"
						textContentType="name"
						value={sign.name}
					/>
				</View>
				<View className="gap-1 px-4 py-3">
					<View className="flex-row justify-between">
						<AppText color="subtle" variant="footnote" weight="semibold">
							{C.note}
						</AppText>
						<AppText color="subtle" variant="footnote">
							{sign.noteCount}
						</AppText>
					</View>
					<TextInput
						accessibilityLabel={C.note}
						className={`${INPUT} min-h-[66px]`}
						editable={!sign.locked}
						maxLength={GIFT_NOTE_MAX_CHARS}
						multiline
						onChangeText={actions.setNote}
						placeholder={C.notePlaceholder}
						placeholderTextColorClassName="accent-foreground/30"
						textAlignVertical="top"
						value={sign.note}
					/>
				</View>
			</SettingsCard>
			{sign.refusal ? (
				<View accessibilityLiveRegion="polite">
					<Footnote className="text-danger">{sign.refusal}</Footnote>
				</View>
			) : (
				<Footnote>{C.footnote}</Footnote>
			)}
		</View>
	);
}
