import { Button, Menu, RNHostView } from "@expo/ui/swift-ui";
import {
	accessibilityHint,
	accessibilityIdentifier,
	accessibilityLabel,
	disabled as disabledWhen,
} from "@expo/ui/swift-ui/modifiers";
import { Presets } from "react-native-pulsar";
import { ThemedHost } from "@/components/shared/themed-host";
import { type ChoiceMenuProps, TriggerFace } from "./choice-face";

/**
 * A trigger that opens a menu of choices: a SwiftUI `Menu` whose label is
 * the RN trigger,
 * hosted in SwiftUI. A SwiftUI `Text` can't reach the theme's faces
 * (loaded under `useFonts` keys, not PostScript names), so a label drawn
 * in SwiftUI would be set in the system font.
 */
export function ChoiceMenu<T extends string>({
	choices,
	onPick,
	disabled,
	label,
	offHint,
	testID,
	children,
}: ChoiceMenuProps<T>) {
	return (
		<ThemedHost matchContents>
			<Menu
				label={
					<RNHostView matchContents>
						<TriggerFace>{children}</TriggerFace>
					</RNHostView>
				}
				modifiers={[
					disabledWhen(disabled),
					accessibilityLabel(label),
					accessibilityIdentifier(testID),
					...(offHint ? [accessibilityHint(offHint)] : []),
				]}
			>
				{choices.map((c) => (
					<Button
						key={c.id}
						label={c.label}
						onPress={() => {
							Presets.System.selection();
							onPick(c.id);
						}}
					/>
				))}
			</Menu>
		</ThemedHost>
	);
}
