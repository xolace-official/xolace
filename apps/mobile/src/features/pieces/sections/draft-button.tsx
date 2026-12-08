import type { ReactNode } from "react";
import { type StyleProp, View, type ViewStyle } from "react-native";
import { PressScale } from "@/components/shared/press-scale";
import { ChoiceMenu } from "../choice-menu";
import { PIECES_COPY as C } from "../copy";
import { canDraft } from "../pieces-model";
import { useSectionsSheet } from "./sections-data";

/**
 * A draft button on the Sections sheet (Draft the sections, Draft again):
 * one tap, or with lines written, a menu of keeping them or writing new
 * ones. Either way it wears the look its caller draws, and is off while a
 * draft runs, offline, or with no description.
 */
export function DraftButton({
	label,
	hint,
	className,
	style,
	testID,
	children,
}: {
	/** What the button says, read for the menu. */
	label: string;
	/** Why it's off, when it says so. */
	hint?: string;
	className?: string;
	style?: StyleProp<ViewStyle>;
	testID: string;
	children: ReactNode;
}) {
	const { state, actions } = useSectionsSheet();
	// Drafting needs Xolace and a description; the plan's edits don't (#1009).
	const disabled = !(canDraft(state) && state.description);
	if (state.lyricsChoices.length > 1) {
		return (
			<ChoiceMenu
				choices={state.lyricsChoices.map((id) => ({
					id,
					label: C.sectionsSheet.lyricsChoices[id],
				}))}
				disabled={disabled}
				label={label}
				menuHint={C.sectionsSheet.lyricsMenuHint}
				offHint={hint}
				onPick={(choice) => actions.draft(choice)}
				testID={testID}
			>
				<View className={className} style={style}>
					{children}
				</View>
			</ChoiceMenu>
		);
	}
	return (
		<PressScale
			accessibilityHint={hint}
			accessibilityState={{ disabled }}
			className={className}
			disabled={disabled}
			// Not `actions.draft` itself: the press event would arrive as the choice.
			onPress={() => actions.draft()}
			style={style}
			testID={testID}
		>
			{children}
		</PressScale>
	);
}
