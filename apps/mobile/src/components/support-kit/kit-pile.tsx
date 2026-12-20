import { View } from "react-native";
import { COVER_RADIUS, KitCover } from "@/components/support-kit/kit-cover";

const TILT = [
	[-4, 3],
	[3, -3],
	[-2, 4],
	[4, -2],
] as const;

/** A stable tilt per cover, so the same kit always stacks the same way. */
function tiltOf(coverKey: string): readonly [number, number] {
	let sum = 0;
	for (const ch of coverKey) {
		sum += ch.charCodeAt(0);
	}
	return TILT[sum % TILT.length] ?? TILT[0];
}

/** A kit's cover drawn as a small stack of tilted cards: "a few things inside". */
export function KitPile({
	coverKey,
	size,
}: {
	coverKey: string;
	size: number;
}) {
	const [back, mid] = tiltOf(coverKey);
	const card = {
		borderCurve: "continuous" as const,
		borderRadius: size * COVER_RADIUS,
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
				<KitCover coverKey={coverKey} size={size} />
			</View>
		</View>
	);
}
