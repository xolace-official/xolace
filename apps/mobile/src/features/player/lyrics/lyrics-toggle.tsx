import { Pressable } from "react-native";
import { Icon } from "@/components/shared/icon";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { PlayerGlass } from "../chrome/player-glass";
import { PLAYER_COPY } from "../copy";
import { P } from "../player-metrics";

/** The quote bubble, the size of the sleep timer's moon. */
const BUBBLE = 17;
/** Reach past the glass, as the ✕ beside it does. */
const SLOP = 8;
const GLASS = {
	alignItems: "center",
	borderCurve: "continuous",
	borderRadius: P.glass / 2,
	height: P.glass,
	justifyContent: "center",
	width: P.glass,
} as const;

/** Lyrics on or off, at the edge with the sleep timer beside it (#1006). */
export function LyricsToggle({
	top,
	right = P.glassSide,
	on,
	onChange,
}: {
	top: number;
	/** From the screen's edge: further in when a button sits outside it. */
	right?: number;
	on: boolean;
	onChange: (on: boolean) => void;
}) {
	const ink = useTokenColor("player-ink");
	return (
		<Pressable
			accessibilityHint={PLAYER_COPY.piece.lyricsHint}
			accessibilityLabel={PLAYER_COPY.piece.lyrics}
			accessibilityRole="switch"
			accessibilityState={{ checked: on }}
			className="absolute"
			hitSlop={SLOP}
			onPress={() => {
				playSoftPress();
				onChange(!on);
			}}
			style={{ right, top }}
			testID="piece-lyrics-toggle"
		>
			<PlayerGlass style={GLASS}>
				<Icon
					color={ink}
					name={{
						android: "lyrics",
						ios: on ? "quote.bubble.fill" : "quote.bubble",
					}}
					size={BUBBLE}
					weight="semibold"
				/>
			</PlayerGlass>
		</Pressable>
	);
}
