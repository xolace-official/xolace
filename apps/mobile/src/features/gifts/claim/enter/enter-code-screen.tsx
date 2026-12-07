import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { Footnote, SettingsCard } from "@/components/settings-kit/parts";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { GIFTS_COPY } from "../../copy";
import { enteredCode } from "../claim-model";

const C = GIFTS_COPY.claim.enter;
/** Room for a code typed with spaces and a dash, not an essay. */
const MAX_TYPED = 20;

/**
 * Settings › Claim a gift (#1025): where a gift's code is typed. A code that
 * can be one opens the claim sheet, which looks it up and claims it; the
 * field clears, so the code isn't left behind once the sheet closes.
 */
export function EnterCodeScreen() {
	const router = useRouter();
	const [typed, setTyped] = useState("");
	const [tried, setTried] = useState(false);
	const { code, hint } = enteredCode(typed);

	const next = () => {
		setTried(true);
		if (code) {
			setTyped("");
			setTried(false);
			router.push({ params: { code }, pathname: "/gift/[code]" });
		}
	};

	return (
		<ScrollView
			className="bg-background"
			contentContainerClassName="gap-4 pt-3 pb-10"
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
		>
			<SettingsCard className="px-4 py-3">
				<TextInput
					accessibilityHint={C.footnote}
					accessibilityLabel={C.label}
					autoCapitalize="characters"
					autoComplete="off"
					autoCorrect={false}
					autoFocus
					className="py-2 text-center font-semibold text-[22px] text-foreground tracking-[3px]"
					maxLength={MAX_TYPED}
					onChangeText={setTyped}
					onSubmitEditing={next}
					placeholder={C.placeholder}
					placeholderTextColorClassName="accent-foreground/30"
					returnKeyType="go"
					spellCheck={false}
					value={typed}
				/>
			</SettingsCard>
			{tried && hint ? (
				<Footnote className="text-danger">{hint}</Footnote>
			) : (
				<Footnote>{C.footnote}</Footnote>
			)}
			<View className="px-gutter">
				<SheetButton
					disabled={typed.trim() === ""}
					label={C.next}
					onPress={next}
					primary
				/>
			</View>
		</ScrollView>
	);
}
