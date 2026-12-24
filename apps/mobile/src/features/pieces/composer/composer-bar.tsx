import { PIECE_DESCRIPTION_MAX_CHARS } from "@xolace/backend/shared";
import { TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassSurface } from "@/components/shared/glass-surface";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { usePiecesScreen } from "../pieces-data";
import { canMake, isBusy } from "../pieces-model";
import { sungWords } from "../words-model";
import { ComposerChips } from "./composer-chips";
import { LengthMenu } from "./length-menu";
import { LyricsField } from "./lyrics-field";
import { MakeOrb } from "./make-orb";
import { PriceLine } from "./price-line";
import { SectionsNote } from "./sections-note";

const RADIUS = 28;
const FIELD = { fontSize: 17, maxHeight: 110, minHeight: 28 };
const UNDER = 4;

/**
 * The glass composer pinned at the bottom: the chips (#1000), the lyrics
 * with Lyrics on (or, with a plan, where they are: #1001), the words, the
 * length, the price and generate.
 */
export function ComposerBar() {
	const { state, actions } = usePiecesScreen();
	const { description, lengthS, lyricsOn, sections } = state.words;
	const insets = useSafeAreaInsets();
	const muted = useTokenColor("muted");
	const fg = useTokenColor("foreground");
	const ready = canMake({
		busy: isBusy(state.pieces),
		description,
		drafting: state.drafting,
		lengthS,
		// With a plan, its lines are what's sung (#1001).
		lyrics: sungWords(state.words),
		lyricsOn,
		paused: state.paused,
		quoted: state.quoted,
		reach: state.reach,
		sending: state.sending,
		total: state.total,
	});
	return (
		<KeyboardStickyView
			offset={{ closed: 0, opened: insets.bottom + UNDER - KEYBOARD_GAP }}
			style={{ bottom: 0, left: 0, position: "absolute", right: 0 }}
		>
			<View className="px-3" style={{ paddingBottom: insets.bottom + UNDER }}>
				<GlassSurface className="gap-2.5 px-3.5 pt-3 pb-3" radius={RADIUS}>
					<ComposerChips />
					{lyricsOn && sections ? <SectionsNote /> : null}
					{lyricsOn && !sections ? <LyricsField /> : null}
					<TextInput
						accessibilityLabel={C.descriptionPlaceholder}
						editable={!state.drafting}
						maxLength={PIECE_DESCRIPTION_MAX_CHARS}
						multiline
						onChangeText={(t) => actions.setWords({ description: t })}
						placeholder={C.descriptionPlaceholder}
						placeholderTextColor={muted}
						style={{ ...FIELD, color: fg }}
						testID="piece-description"
						value={description}
					/>
					<View className="flex-row items-center gap-2.5">
						<LengthMenu
							onChange={(s) => actions.setWords({ lengthS: s })}
							value={lengthS}
						/>
						<View className="flex-1">
							<PriceLine lengthS={lengthS} />
						</View>
						<MakeOrb
							disabled={!ready}
							onPress={actions.make}
							sending={state.sending}
						/>
					</View>
				</GlassSurface>
			</View>
		</KeyboardStickyView>
	);
}
