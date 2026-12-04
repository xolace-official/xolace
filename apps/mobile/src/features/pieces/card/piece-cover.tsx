import { PieceArt } from "@/components/shared/piece-art";
import { coverColors } from "@/lib/piece-cover";

/** The card's corner, as a share of the cover's side. */
const RADIUS = 0.22;

/** A piece's default cover on its card: a wash tinted by a hue from its id. */
export function PieceCover({
	id,
	making,
	size,
}: {
	id: string;
	making: boolean;
	size: number;
}) {
	return (
		<PieceArt
			colors={coverColors(id)}
			making={making}
			radius={size * RADIUS}
			size={size}
		/>
	);
}
