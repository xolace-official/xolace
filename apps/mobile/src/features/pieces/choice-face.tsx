import type { ReactNode } from "react";
import { View } from "react-native";

/** One thing a choice menu offers: what it's for, and what it says. */
type Choice<T extends string> = { id: T; label: string };

/** What `ChoiceMenu` takes, on both platforms. */
export type ChoiceMenuProps<T extends string> = {
	choices: readonly Choice<T>[];
	onPick: (id: T) => void;
	disabled: boolean;
	/** What the trigger says, read for the menu. */
	label: string;
	/** Android: that the trigger opens a menu. iOS says so itself. */
	menuHint: string;
	/** Why the trigger is off, on both platforms; on Android in place of `menuHint`. */
	offHint?: string;
	testID: string;
	/** Android: the trigger's press haptic, as its one-tap twin plays. */
	haptic?: () => void;
	/** What the trigger draws, with nothing to press in it. */
	children: ReactNode;
};

/** The trigger's look, hidden from accessibility: the menu carries its label. */
export function TriggerFace({ children }: { children: ReactNode }) {
	return (
		<View
			accessibilityElementsHidden
			accessible={false}
			importantForAccessibility="no-hide-descendants"
		>
			{children}
		</View>
	);
}
