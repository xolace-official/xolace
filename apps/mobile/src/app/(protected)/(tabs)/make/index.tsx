import { PiecesData } from "@/features/pieces/pieces-data";
import { PiecesScreen } from "@/features/pieces/pieces-screen";

export default function MakeRoute() {
	return (
		<PiecesData>
			<PiecesScreen />
		</PiecesData>
	);
}
