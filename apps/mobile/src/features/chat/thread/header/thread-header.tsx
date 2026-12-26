import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "@/components/shared/styled";
import { clearOf } from "@/design/clear-of";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";
import { Bar, NamePill } from "./bar";
import { Face } from "./face";

const HEIGHT = 100;
const FADE_BELOW = 28;
/** Glass needs a near-solid page behind it; the solid pills only a light one, or it reads as fog. */
const FADE = isLiquidGlassAvailable()
	? { alphas: [1, 0.95, 0], locations: [0, 0.7, 1] as const }
	: { alphas: [0.88, 0.55, 0], locations: [0, 0.55, 1] as const };

/** How far below the top of the screen the thread starts. */
export const headerHeight = (topInset: number) => topInset + HEIGHT;

/** The connection first: what they were doing may have changed since it went. */
function spokenName(name: string, connection?: string, typing = false) {
	if (connection) {
		return `${name}. ${connection}`;
	}
	return typing ? COPY.header.typing(name) : name;
}

/** Floats over the thread, which scrolls under it. No `who` until the thread is here. */
export function ThreadHeader({
	who,
}: {
	who?: { avatarUrl?: string; name: string };
}) {
	const { state } = useThreadScreen();
	const { connection, typing } = state;
	const insets = useSafeAreaInsets();
	const page = useTokenColor("background");
	const [top, middle, bottom] = FADE.alphas;
	return (
		<>
			<Stack.Screen options={{ headerShown: false }} />
			<View
				className="absolute top-0 right-0 left-0 z-10"
				pointerEvents="box-none"
				style={{ height: headerHeight(insets.top) }}
			>
				<LinearGradient
					className="absolute top-0 right-0 left-0"
					colors={[
						clearOf(page, top),
						clearOf(page, middle),
						clearOf(page, bottom),
					]}
					locations={FADE.locations}
					pointerEvents="none"
					style={{ bottom: -FADE_BELOW }}
				/>
				<View pointerEvents="box-none" style={{ marginTop: insets.top + 2 }}>
					<Bar />
					{who ? (
						<View
							accessibilityLabel={spokenName(who.name, connection, typing)}
							accessibilityRole="header"
							accessible
							className="absolute top-0 right-20 left-20 items-center"
							pointerEvents="none"
						>
							<Face name={who.name} photoUrl={who.avatarUrl} />
							<View className="-mt-2.5">
								<NamePill
									name={who.name}
									subtitle={connection ?? (typing ? COPY.typing : undefined)}
								/>
							</View>
						</View>
					) : null}
				</View>
			</View>
		</>
	);
}
