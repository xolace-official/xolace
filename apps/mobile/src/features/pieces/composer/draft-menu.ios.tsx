import { Button, Menu, RNHostView } from "@expo/ui/swift-ui";
import {
	accessibilityIdentifier,
	accessibilityLabel,
	disabled as disabledWhen,
} from "@expo/ui/swift-ui/modifiers";
import { Presets } from "react-native-pulsar";
import { ThemedHost } from "@/components/shared/themed-host";
import { PIECES_COPY as C } from "../copy";
import type { DraftTarget } from "../words-model";
import { ChipFace, DRAFT_CHIP } from "./chip";

/**
 * The Draft for me chip with a choice (Lyrics on, a description written):
 * a native menu of drafting lyrics or polishing the description. Its label
 * is the RN chip itself, hosted in SwiftUI: a SwiftUI `Text` can't reach
 * the theme's faces (loaded under `useFonts` keys, not PostScript names),
 * so a drawn capsule would set the label in the system font.
 */
export function DraftMenu({
	label,
	disabled,
	choices,
	onPick,
}: {
	label: string;
	disabled: boolean;
	choices: readonly DraftTarget[];
	onPick: (what: DraftTarget) => void;
}) {
	return (
		<ThemedHost matchContents>
			<Menu
				label={
					<RNHostView matchContents>
						<ChipFace
							disabled={disabled}
							icon={DRAFT_CHIP.icon}
							label={label}
						/>
					</RNHostView>
				}
				modifiers={[
					disabledWhen(disabled),
					accessibilityLabel(label),
					accessibilityIdentifier(DRAFT_CHIP.testID),
				]}
			>
				{choices.map((what) => (
					<Button
						key={what}
						label={C.draft.choices[what]}
						onPress={() => {
							Presets.System.selection();
							onPick(what);
						}}
					/>
				))}
			</Menu>
		</ThemedHost>
	);
}
