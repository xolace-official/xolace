import { useState } from "react";
import { TextInput, type TextInputInstance, View } from "react-native";
import { Footnote, SettingsCard } from "@/components/settings-kit/parts";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { useKeepsWords, useWordsBack } from "@/lib/use-kept-words";
import { GIFTS_COPY } from "../../copy";
import { enteredCode } from "../claim-model";
import { useFocusWhen } from "./use-focus-when";

const C = GIFTS_COPY.claim.enter;
/** Room for a code typed with spaces and a dash, not an essay. */
const MAX_TYPED = 20;
const SHEET = "gift-code";

type CodeEntryState = ReturnType<typeof useCodeEntry>;

/**
 * What's typed into a gift code field (#1025, #1027). A code that can be one
 * goes to `onCode` (normalized) and the field clears, so it isn't left behind.
 */
export function useCodeEntry(onCode: (code: string) => void) {
	// The sheet is offered once, so what it kept also comes back in Settings › Claim a gift.
	const back = useWordsBack<string>(SHEET);
	const [typed, setTyped] = useState(back ?? "");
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

	return {
		empty: typed.trim() === "",
		hint: tried ? hint : undefined,
		next,
		setTyped,
		typed,
	};
}

/** The code field and the line under it; the button is the caller's. */
export function CodeField({
	autoFocus = true,
	entry,
	footnote = C.footnote,
}: {
	autoFocus?: boolean;
	entry: CodeEntryState;
	footnote?: string;
}) {
	const field = useFocusWhen<TextInputInstance>(autoFocus);
	return (
		<>
			<SettingsCard className="px-4 py-3">
				<TextInput
					accessibilityHint={footnote}
					accessibilityLabel={C.label}
					autoCapitalize="characters"
					autoComplete="off"
					autoCorrect={false}
					autoFocus={autoFocus}
					className="py-2 text-center font-semibold text-[22px] text-foreground tracking-[3px]"
					maxLength={MAX_TYPED}
					onChangeText={entry.setTyped}
					onSubmitEditing={entry.next}
					placeholder={C.placeholder}
					placeholderTextColorClassName="accent-foreground/30"
					ref={field}
					returnKeyType="go"
					spellCheck={false}
					value={entry.typed}
				/>
			</SettingsCard>
			{entry.hint ? (
				<Footnote className="text-danger">{entry.hint}</Footnote>
			) : (
				<Footnote>{footnote}</Footnote>
			)}
		</>
	);
}

/** The "next" button for a code field. */
export function CodeNextButton({ entry }: { entry: CodeEntryState }) {
	return (
		<SheetButton
			disabled={entry.empty}
			label={C.next}
			onPress={entry.next}
			primary
		/>
	);
}

/**
 * The field with its button right under it: the "Have a gift code?" sheet.
 * Settings › Claim a gift keeps its button over the keyboard instead.
 */
export function CodeEntry({
	autoFocus,
	onCode,
	footnote,
}: {
	autoFocus?: boolean;
	onCode: (code: string) => void;
	footnote?: string;
}) {
	const entry = useCodeEntry(onCode);
	useKeepsWords(SHEET, () => (entry.empty ? undefined : entry.typed));
	return (
		<>
			<CodeField autoFocus={autoFocus} entry={entry} footnote={footnote} />
			<View className="px-gutter">
				<CodeNextButton entry={entry} />
			</View>
		</>
	);
}
