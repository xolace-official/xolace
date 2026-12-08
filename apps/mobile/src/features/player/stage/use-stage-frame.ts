import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { P } from "../player-metrics";

/**
 * Where the player's 844-pt board sits on this screen: the cover's top
 * (`stageTop`), centred in the room the board doesn't need, and the glass
 * buttons' top.
 */
export function useStageFrame() {
	const insets = useSafeAreaInsets();
	const { height } = useWindowDimensions();
	const extra = Math.max(
		0,
		height -
			insets.top -
			insets.bottom -
			(P.boardH - P.boardTopInset - P.boardBottomInset)
	);
	return {
		glassTop: insets.top + P.glassTop,
		height,
		stageTop: insets.top + P.coverTop - P.boardTopInset + extra / 2,
	};
}
