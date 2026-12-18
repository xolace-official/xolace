import { useState } from "react";
import { type GestureResponderEvent, Pressable, View } from "react-native";
import { useTokenColor } from "@/lib/use-token-color";
import { waveBars } from "../pieces-model";

const BARS = 48;
const UNPLAYED = 0.45;

/** The piece's waveform, played part lit; a tap seeks there when `onSeek` is given. */
export function Waveform({
	peaks,
	progress,
	height,
	onSeek,
}: {
	peaks: readonly number[] | undefined;
	progress: number;
	height: number;
	onSeek?: (fraction: number) => void;
}) {
	const lit = useTokenColor("foreground");
	const dim = useTokenColor("muted");
	const [width, setWidth] = useState(0);
	const seek = (e: GestureResponderEvent) => {
		if (onSeek && width > 0) {
			onSeek(Math.min(1, Math.max(0, e.nativeEvent.locationX / width)));
		}
	};
	return (
		<Pressable
			accessible={false}
			className="flex-1"
			disabled={!onSeek}
			onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
			onPress={seek}
		>
			<View
				className="flex-row items-center gap-[2px]"
				pointerEvents="none"
				style={{ height }}
			>
				{waveBars(peaks, BARS).map((v, i) => {
					const played = (i + 1) / BARS <= progress;
					return (
						<View
							// biome-ignore lint/suspicious/noArrayIndexKey: a fixed number of bars, each a place on the waveform
							key={i}
							style={{
								backgroundColor: played ? lit : dim,
								borderRadius: 2,
								flex: 1,
								height: v * height,
								opacity: played ? 1 : UNPLAYED,
							}}
						/>
					);
				})}
			</View>
		</Pressable>
	);
}
