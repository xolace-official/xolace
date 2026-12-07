import { useState } from "react";
import { TextInput, View } from "react-native";
import { Footnote, SettingsCard } from "@/components/settings-kit/parts";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { GIFTS_COPY } from "../../copy";
import { enteredCode } from "../claim-model";

const C = GIFTS_COPY.claim.enter;
/** Room for a code typed with spaces and a dash, not an essay. */
const MAX_TYPED = 20;

/**
 * Where a gift's code is typed (#1025, #1027): Settings › Claim a gift and the
 * "Have a gift code?" sheet. A code that can be one goes to `onCode`
 * (normalized) and the field clears, so it isn't left behind.
 */
export function CodeEntry({
	onCode,
	footnote = C.footnote,
}: {
	onCode: (code: string) => void;
	footnote?: string;
}) {
	const [typed, setTyped] = useState("");
	const [tried, setTried] = useState(false);
	const { code, hint } = enteredCode(typed);

	const next = () => {
		setTried(true);
		if (code) {
			setTyped("");
			setTried(false);
			onCode(code);
		}
	};

	return (
		<>
			<SettingsCard className="px-4 py-3">
				<TextInput
					accessibilityHint={footnote}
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
				<Footnote>{footnote}</Footnote>
			)}
			<View className="px-gutter">
				<SheetButton
					disabled={typed.trim() === ""}
					label={C.next}
					onPress={next}
					primary
				/>
			</View>
		</>
	);
}
