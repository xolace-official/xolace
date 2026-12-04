import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { playSoftPress } from "@/lib/haptics";
import { PIECES_COPY as C } from "../copy";
import { usePiecesScreen } from "../pieces-data";

/** With a plan and Lyrics on, the lyrics field gives way to where the lyrics are (#1001). */
export function SectionsNote() {
	const { actions } = usePiecesScreen();
	return (
		<PressScale
			accessibilityRole="button"
			className="rounded-tile bg-surface-secondary/60 p-2.5"
			haptic={playSoftPress}
			onPress={actions.openSections}
			testID="piece-sections-note"
		>
			<AppText color="muted" variant="footnote">
				{C.sectionsNote}
			</AppText>
		</PressScale>
	);
}
