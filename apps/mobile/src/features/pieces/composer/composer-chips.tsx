import { View } from "react-native";
import { playSoftPress } from "@/lib/haptics";
import { ChoiceMenu } from "../choice-menu";
import { PIECES_COPY as C } from "../copy";
import { draftChoices } from "../draft-model";
import { usePiecesScreen } from "../pieces-data";
import { canDraft, draftChipLabel } from "../pieces-model";
import { Chip, ChipFace, DRAFT_CHIP } from "./chip";

/**
 * Lyrics, Sections (#1001) and Draft for me over the composer's words
 * (#1000). Sections is on once the maker kept a plan.
 */
export function ComposerChips() {
	const { state, actions } = usePiecesScreen();
	const { lyricsOn } = state.words;
	const planned = state.words.sections !== null;
	return (
		<View className="flex-row flex-wrap gap-2">
			<Chip
				icon={
					lyricsOn
						? { android: "check", ios: "checkmark" }
						: { android: "add", ios: "plus" }
				}
				label={C.lyrics.chip}
				on={lyricsOn}
				onPress={() => actions.toggleLyrics(!lyricsOn)}
				testID="piece-lyrics-chip"
			/>
			<Chip
				disabled={state.drafting || state.sending}
				icon={
					planned
						? { android: "check", ios: "checkmark" }
						: { android: "add", ios: "plus" }
				}
				label={C.sections}
				on={planned}
				onPress={actions.openSections}
				testID="piece-sections-chip"
			/>
			<DraftChip />
		</View>
	);
}

/**
 * Draft for me: one tap, or with Lyrics on and lyrics or a description
 * written, a menu of what to draft (`draftChoices`). Free, but it needs
 * Xolace (#1009): the price line says why it's off.
 */
function DraftChip() {
	const { state, actions } = usePiecesScreen();
	const choices = draftChoices(state.words);
	const label = draftChipLabel(state);
	const off = !canDraft(state);
	if (choices.length > 1) {
		return (
			<ChoiceMenu
				choices={choices.map((id) => ({ id, label: C.draft.choices[id] }))}
				disabled={off}
				haptic={playSoftPress}
				label={label}
				menuHint={C.draft.menuHint}
				onPick={(choice) => actions.draft(choice)}
				testID={DRAFT_CHIP.testID}
			>
				<ChipFace disabled={off} icon={DRAFT_CHIP.icon} label={label} />
			</ChoiceMenu>
		);
	}
	return (
		<Chip
			disabled={off}
			icon={DRAFT_CHIP.icon}
			label={label}
			// Not `actions.draft` itself: the press event would arrive as the target.
			onPress={() => actions.draft()}
			testID={DRAFT_CHIP.testID}
		/>
	);
}
