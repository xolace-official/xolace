import { ComposerScreen } from "@/features/pieces/composer-screen";
import { PiecesData } from "@/features/pieces/pieces-data";

export default function ComposePieceRoute() {
	return (
		<PiecesData>
			<ComposerScreen />
		</PiecesData>
	);
}
