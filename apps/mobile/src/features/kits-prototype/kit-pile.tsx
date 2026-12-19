// PROTOTYPE (#1192): a kit's cover as a small pile, so it reads as "a few things inside".
// From amber's CoverStack (sample apps): two blank cards behind, a seeded tilt each.
import { View } from "react-native";
import { KitCover } from "./parts";

const TILT = [
	[-4, 3],
	[3, -3],
	[-2, 4],
	[4, -2],
	[-3, 2],
	[2, -4],
] as const;

export function KitPile({ cover, size }: { cover: number; size: number }) {
	const [back, mid] = TILT[cover % TILT.length];
	const card = {
		borderCurve: "continuous" as const,
		borderRadius: size * 0.24,
		height: size,
		position: "absolute" as const,
		width: size,
	};
	return (
		<View style={{ height: size + 8, width: size + 8 }}>
			<View
				className="border border-border bg-surface-secondary"
				style={{
					...card,
					left: 4,
					top: 6,
					transform: [{ rotate: `${back}deg` }],
				}}
			/>
			<View
				className="border border-border bg-surface"
				style={{
					...card,
					left: 4,
					top: 3,
					transform: [{ rotate: `${mid}deg` }],
				}}
			/>
			<View style={{ left: 4, position: "absolute", top: 0 }}>
				<KitCover cover={cover} size={size} />
			</View>
		</View>
	);
}
