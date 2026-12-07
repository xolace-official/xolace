import { useState } from "react";
import { Keyboard, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { useSectionsSheet } from "./sections-data";
import { StyleAdd } from "./style-add";
import { StyleChip } from "./style-chip";
import {
	addStyle,
	canAddStyle,
	dropStyle,
	styleNotice,
	styleRefusal,
	styleWhy,
} from "./style-model";

const INFO = { android: "info", ios: "info.circle" } as const;

/**
 * The styles on the whole piece (`partKey` null) or on one part (#1040):
 * the chips, a way to add one while there's room, and the info icon that
 * opens what a style is.
 */
export function StyleRow({
	partKey,
	name,
	styles,
	small = false,
	testID,
}: {
	partKey: string | null;
	/** The part's name, for the labels; null for the whole piece. */
	name: string | null;
	styles: string[];
	small?: boolean;
	testID: string;
}) {
	const { state, actions } = useSectionsSheet();
	const subtle = useTokenColor("subtle");
	// The style being typed; null while the field is closed.
	const [text, setText] = useState<string | null>(null);
	const { sheet } = state;
	// Said once return, leaving the field or ✓ didn't add what's typed.
	const why =
		text !== null && sheet ? styleWhy(sheet, partKey, text, state.told) : null;
	/** Opens, fills or closes the field, and tells the sheet: ✓ keeps what's typed. */
	const type = (typing: string | null) => {
		setText(typing);
		actions.typeStyle(partKey, typing);
	};

	/** Adds what's typed, or says why not; return keeps the field for the next one. */
	const add = (another: boolean) => {
		if (text === null || !sheet || state.drafting) {
			return;
		}
		const refusal = styleRefusal(sheet, partKey, text);
		if (refusal) {
			if (styleNotice(refusal)) {
				actions.tellStyle(partKey, text);
			} else {
				// Nothing to say about an empty field: it closes.
				type(null);
			}
			return;
		}
		const next = addStyle(sheet, partKey, text);
		actions.edit((s) => addStyle(s, partKey, text));
		type(another && canAddStyle(next, partKey) ? "" : null);
	};

	return (
		<View className="gap-2">
			{/* The info icon keeps its corner however the chips wrap. */}
			<View className="flex-row items-start gap-2">
				<View
					className={cn(
						"flex-1 flex-row flex-wrap items-center",
						small ? "gap-1.5" : "gap-2"
					)}
				>
					{styles.map((style) => (
						<StyleChip
							key={style}
							label={style}
							onRemove={() => actions.edit((s) => dropStyle(s, partKey, style))}
							small={small}
						/>
					))}
					{sheet && canAddStyle(sheet, partKey) ? (
						<StyleAdd
							disabled={state.drafting}
							name={name}
							onChange={type}
							onDone={() => add(false)}
							onOpen={() => type("")}
							onSubmit={() => add(true)}
							small={small}
							testID={`${testID}-add`}
							text={text}
						/>
					) : null}
				</View>
				<PressScale
					accessibilityLabel={C.sectionsSheet.styleHint.label}
					accessibilityRole="button"
					className={small ? "py-1.5" : "py-2"}
					hitSlop={10}
					onPress={() => {
						// The hint rises from the bottom, where the keyboard is.
						Keyboard.dismiss();
						actions.showHint(name);
					}}
					testID={`${testID}-info`}
				>
					<Icon color={subtle} name={INFO} size={small ? 15 : 17} />
				</PressScale>
			</View>
			{why ? (
				<AppText
					accessibilityLiveRegion="polite"
					color="dangerInk"
					testID={`${testID}-notice`}
					variant="caption"
				>
					{why}
				</AppText>
			) : null}
		</View>
	);
}
