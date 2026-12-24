import { TextInput, type TextInputProps, View } from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";
import { AppText } from "@/components/shared/app-text";
import { useScheme } from "@/design/scheme";
import { BODY_MAX_SCALE } from "@/design/type";
import { MAKE_KIT } from "../copy";

/** What Return does: on to the next field, put the keyboard away, or a new line. */
const RETURN_KEY = {
	done: { returnKeyType: "done", submitBehavior: "blurAndSubmit" },
	newline: {},
	next: {
		onSubmitEditing: () => KeyboardController.setFocusTo("next"),
		returnKeyType: "next",
		submitBehavior: "submit",
	},
} as const satisfies Record<string, TextInputProps>;

/** A labelled field with an example in it and a line saying what it's for. */
export function WordsField({
	autoFocus,
	example,
	hint,
	label,
	max,
	onChange,
	optional,
	returnKey = "done",
	testID,
	value,
}: {
	autoFocus?: boolean;
	example: string;
	hint?: string;
	label: string;
	max: number;
	onChange: (words: string) => void;
	optional?: boolean;
	returnKey?: keyof typeof RETURN_KEY;
	testID?: string;
	value: string;
}) {
	const scheme = useScheme();
	return (
		<View className="gap-1.5">
			<View className="flex-row items-baseline justify-between px-1">
				<AppText variant="footnote" weight="semibold">
					{label}
				</AppText>
				{optional ? (
					<AppText color="subtle" variant="caption">
						{MAKE_KIT.item.optional}
					</AppText>
				) : null}
			</View>
			<View className="min-h-13 justify-center rounded-row border border-separator bg-surface px-4 py-3">
				<TextInput
					accessibilityHint={hint}
					accessibilityLabel={label}
					autoFocus={autoFocus}
					className="py-0 font-normal text-[17px] text-foreground"
					keyboardAppearance={scheme}
					maxFontSizeMultiplier={BODY_MAX_SCALE}
					maxLength={max}
					multiline
					onChangeText={onChange}
					placeholder={example}
					placeholderTextColorClassName="accent-subtle"
					testID={testID}
					value={value}
					{...RETURN_KEY[returnKey]}
				/>
			</View>
			{hint ? (
				<AppText className="px-1" color="muted" variant="caption">
					{hint}
				</AppText>
			) : null}
		</View>
	);
}
