import { useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { ComposerScreen } from "@/features/pieces/composer-screen";
import { useSeeingPieces } from "@/features/pieces/notice/use-notice";
import { PiecesData } from "@/features/pieces/pieces-data";

/** The composer; `?piece=<id>` (credit activity's link) opens it at that piece. */
export default function ComposePieceRoute() {
	const { piece } = useLocalSearchParams<{ piece?: string }>();
	useSeeingPieces(useIsFocused());
	return (
		<PiecesData place="thread">
			<ComposerScreen focus={piece} />
		</PiecesData>
	);
}
