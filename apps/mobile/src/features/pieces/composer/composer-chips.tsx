import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { usePiecesScreen } from "../pieces-data";
import { canDraft } from "../pieces-model";

const ICON_SIZE = 12;
const DISABLED_OPACITY = 0.4;

/** A soft chip on the composer, e.g. "+ Lyrics" (#1000). */
function Chip({
	label,
	icon,
	on = false,
	disabled = false,
	onPress,
	testID,
}: {
	label: string;
	icon: IconName;
	on?: boolean;
	disabled?: boolean;
	onPress?: () => void;
	testID?: string;
}) {
	const ink = useTokenColor(on ? "accent-foreground" : "muted");
	return (
		<PressScale
			accessibilityLabel={label}
			accessibilityState={{ disabled, selected: on }}
			className={cn(
				"flex-row items-center gap-1.5 rounded-full px-3 py-1.5",
				on ? "bg-accent" : "bg-surface-secondary"
			)}
			disabled={disabled}
			haptic={playSoftPress}
			onPress={onPress}
			style={disabled ? { opacity: DISABLED_OPACITY } : undefined}
			testID={testID}
		>
			<Icon color={ink} name={icon} size={ICON_SIZE} weight="semibold" />
			<AppText
				color={on ? "accentForeground" : "muted"}
				variant="footnote"
				weight="semibold"
			>
				{label}
			</AppText>
		</PressScale>
	);
}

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
			<Chip
				// Free, but it needs Xolace (#1009): the price line says why.
				disabled={!canDraft(state)}
				icon={{ android: "auto_awesome", ios: "sparkles" }}
				label={state.drafting ? C.draft.drafting : C.draft.chip}
				onPress={actions.draft}
				testID="piece-draft-chip"
			/>
		</View>
	);
}
