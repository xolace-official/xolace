import { TextInput } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";

const DISABLED_OPACITY = 0.4;
const FIELD_MIN_WIDTH = 112;
const FIELD = {
	small: { fontSize: 12, minWidth: FIELD_MIN_WIDTH, paddingVertical: 4 },
	whole: { fontSize: 13, minWidth: FIELD_MIN_WIDTH, paddingVertical: 6 },
} as const;

/**
 * Add a style (#1040): a chip after the others that opens a small field in
 * its place. Return adds the style and keeps the field for the next one;
 * leaving the field adds what's typed, or closes it when it's empty.
 */
export function StyleAdd({
	text,
	name,
	small,
	disabled,
	onOpen,
	onChange,
	onSubmit,
	onDone,
	testID,
}: {
	/** What's typed; null while the field is closed. */
	text: string | null;
	/** The part's name, for the labels; null for the whole piece. */
	name: string | null;
	small: boolean;
	disabled: boolean;
	onOpen: () => void;
	onChange: (text: string) => void;
	/** Return on the keyboard. */
	onSubmit: () => void;
	/** The field lost focus. */
	onDone: () => void;
	testID: string;
}) {
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	if (text === null) {
		return (
			<PressScale
				accessibilityLabel={C.sectionsSheet.addStyleTo(name)}
				accessibilityState={{ disabled }}
				className={cn(
					"flex-row items-center gap-1.5 rounded-full border border-separator",
					small ? "px-2.5 py-1" : "px-3 py-1.5"
				)}
				disabled={disabled}
				onPress={onOpen}
				style={disabled ? { opacity: DISABLED_OPACITY } : undefined}
				testID={testID}
			>
				<Icon
					color={muted}
					name={{ android: "add", ios: "plus" }}
					size={small ? 8 : 9}
					weight="semibold"
				/>
				<AppText color="muted" variant={small ? "caption" : "footnote"}>
					{C.sectionsSheet.addStyle}
				</AppText>
			</PressScale>
		);
	}
	return (
		<TextInput
			accessibilityLabel={C.sectionsSheet.styleLabel(name)}
			autoCapitalize="none"
			autoFocus
			className={cn(
				"rounded-full bg-surface font-normal",
				small ? "px-2.5" : "px-3"
			)}
			editable={!disabled}
			onBlur={onDone}
			onChangeText={onChange}
			onSubmitEditing={onSubmit}
			placeholder={C.sectionsSheet.stylePlaceholder}
			placeholderTextColor={muted}
			returnKeyType="done"
			style={{ ...(small ? FIELD.small : FIELD.whole), color: fg }}
			submitBehavior="submit"
			testID={`${testID}-input`}
			value={text}
		/>
	);
}
