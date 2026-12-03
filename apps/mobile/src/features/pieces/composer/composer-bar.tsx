import { useState } from "react";
import { TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassSurface } from "@/components/shared/glass-surface";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { usePiecesScreen } from "../pieces-data";
import { canMake, isBusy, PIECE_DESCRIPTION_MAX_CHARS } from "../pieces-model";
import { LengthMenu } from "./length-menu";
import { MakeOrb } from "./make-orb";
import { PriceLine } from "./price-line";

const DEFAULT_LENGTH_S = 60;
const RADIUS = 28;
const FIELD = { fontSize: 17, maxHeight: 110, minHeight: 28 };
const KEYBOARD_GAP = 8;
const UNDER = 4;

/** The glass composer pinned at the bottom: the words, the length, the price and generate. */
export function ComposerBar() {
	const { state, actions } = usePiecesScreen();
	const [description, setDescription] = useState("");
	const [lengthS, setLengthS] = useState(DEFAULT_LENGTH_S);
	const insets = useSafeAreaInsets();
	const muted = useTokenColor("muted");
	const fg = useTokenColor("foreground");
	const ready = canMake({
		busy: isBusy(state.pieces),
		description,
		lengthS,
		quoted: state.quoted,
		sending: state.sending,
		total: state.total,
	});
	const make = async () => {
		if (await actions.make(description, lengthS)) {
			setDescription("");
		}
	};
	return (
		<KeyboardStickyView
			offset={{ closed: 0, opened: insets.bottom - KEYBOARD_GAP }}
			style={{ bottom: 0, left: 0, position: "absolute", right: 0 }}
		>
			<View className="px-3" style={{ paddingBottom: insets.bottom + UNDER }}>
				<GlassSurface className="gap-2.5 px-3.5 pt-3 pb-3" radius={RADIUS}>
					<TextInput
						accessibilityLabel={C.descriptionPlaceholder}
						maxLength={PIECE_DESCRIPTION_MAX_CHARS}
						multiline
						onChangeText={(t) => {
							setDescription(t);
							if (state.notice) {
								actions.clearNotice();
							}
						}}
						placeholder={C.descriptionPlaceholder}
						placeholderTextColor={muted}
						style={{ ...FIELD, color: fg }}
						testID="piece-description"
						value={description}
					/>
					<View className="flex-row items-center gap-2.5">
						<LengthMenu
							onChange={(s) => {
								setLengthS(s);
								actions.clearNotice();
							}}
							value={lengthS}
						/>
						<View className="flex-1">
							<PriceLine lengthS={lengthS} />
						</View>
						<MakeOrb disabled={!ready} onPress={make} sending={state.sending} />
					</View>
				</GlassSurface>
			</View>
		</KeyboardStickyView>
	);
}
