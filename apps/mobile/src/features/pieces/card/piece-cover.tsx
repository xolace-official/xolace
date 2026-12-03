import { ActivityIndicator } from "react-native";
import { Icon } from "@/components/shared/icon";
import { LinearGradient } from "@/components/shared/styled";
import { coverColors } from "../pieces-model";

const RADIUS = 0.22;
const NOTE = 0.32;
const INK = "#ffffff";
const START = { x: 0, y: 0 };
const END = { x: 1, y: 1 };

/** A piece's default cover: a wash tinted by a hue from its id. */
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
		<LinearGradient
			className="items-center justify-center border-continuous"
			colors={coverColors(id)}
			end={END}
			start={START}
			style={{ borderRadius: size * RADIUS, height: size, width: size }}
		>
			{making ? (
				<ActivityIndicator color={INK} />
			) : (
				<Icon
					color={INK}
					name={{ android: "music_note", ios: "music.note" }}
					size={size * NOTE}
				/>
			)}
		</LinearGradient>
	);
}
