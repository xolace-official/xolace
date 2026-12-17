import { PIECE_LYRICS_MAX_CHARS } from "@xolace/backend/shared";
import { TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { usePiecesScreen } from "../pieces-data";

const FIELD = { fontSize: 15, maxHeight: 96, minHeight: 40 };

/**
 * The maker's lyrics, with Lyrics on (#1000), and the one line that says
 * where the words go. Draft for me fills it; it's always theirs to edit.
 */
export function LyricsField() {
	const { state, actions } = usePiecesScreen();
	const muted = useTokenColor("muted");
	const fg = useTokenColor("foreground");
	return (
		<View className="gap-1.5 rounded-tile bg-surface-secondary/60 p-2.5">
			<TextInput
				accessibilityLabel={C.lyrics.label}
				editable={!state.drafting}
				maxLength={PIECE_LYRICS_MAX_CHARS}
				multiline
				onChangeText={(t) => actions.setWords({ lyrics: t })}
				placeholder={C.lyrics.placeholder}
				placeholderTextColor={muted}
				style={{ ...FIELD, color: fg }}
				testID="piece-lyrics"
				value={state.words.lyrics}
			/>
			<AppText color="subtle" variant="caption">
				{C.lyrics.privacy}
			</AppText>
		</View>
	);
}
