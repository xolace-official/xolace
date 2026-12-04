import { useLocalSearchParams } from "expo-router";
import { ComposerScreen } from "@/features/pieces/composer-screen";
import { PiecesData } from "@/features/pieces/pieces-data";

/** The composer; `?piece=<id>` (credit activity's link) opens it at that piece. */
export default function ComposePieceRoute() {
	const { piece } = useLocalSearchParams<{ piece?: string }>();
	return (
		<PiecesData place="thread">
			<ComposerScreen focus={piece} />
		</PiecesData>
	);
}
