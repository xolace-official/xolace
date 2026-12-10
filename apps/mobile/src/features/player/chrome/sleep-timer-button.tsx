import { Pressable } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import { AppMenu } from "@/components/shared/app-menu";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { useTokenColor } from "@/lib/use-token-color";
import { PLAYER_COPY } from "../copy";
import { usePlayer } from "../player-data";
import { INK, MOTION, OUT, P } from "../player-metrics";
import { SLEEP_MENU } from "../player-model";
import { PlayerGlass } from "./player-glass";
import { useSleepPick } from "./use-sleep-pick";

const MOON = 17;
const WIDEN = LinearTransition.duration(MOTION.widen)
	.easing(OUT)
	.reduceMotion(PLAY_AS_CHOSEN.reduceMotion);

export function SleepTimerButton({
	top,
	reduced,
	right = P.glassSide,
}: {
	top: number;
	reduced: boolean;
	/** From the screen's edge: further in when a button sits outside it. */
	right?: number;
}) {
	const { state } = usePlayer();
	const { choice, pill, fading, voice } = state.sleep;
	const ink = useTokenColor("player-ink");
	const pick = useSleepPick();
	const on = choice !== "off";
	const choices = [
		...SLEEP_MENU,
		{ key: "end" as const, label: PLAYER_COPY.sleepEnd },
	];
	const items = choices.map((c) => ({
		divider: c.key === "end",
		key: String(c.key),
		label: c.label,
		selected: choice === c.key,
	}));
	return (
		<Animated.View
			className="absolute"
			layout={reduced ? undefined : WIDEN}
			style={{ right, top }}
		>
			<AppMenu
				dark
				items={items}
				onPick={(key) => {
					const c = choices.find((x) => String(x.key) === key);
					if (c) {
						pick(c.key);
					}
				}}
				title={PLAYER_COPY.sleepTitle}
			>
				<Pressable accessibilityLabel={voice} accessibilityRole="button">
					<PlayerGlass
						className="flex-row items-center justify-center gap-1.75"
						style={{
							borderRadius: P.glass / 2,
							height: P.glass,
							minWidth: P.glass,
							paddingLeft: on ? 13 : 0,
							paddingRight: on ? 15 : 0,
						}}
					>
						<Icon
							color={ink}
							name={{ android: "bedtime", ios: "moon.fill" }}
							size={MOON}
						/>
						{on ? (
							<AppText
								className="text-[15px] text-player-ink tabular-nums"
								style={{ opacity: fading ? INK.sleepFading : 1 }}
								variant="callout"
								weight="semibold"
							>
								{pill}
							</AppText>
						) : null}
					</PlayerGlass>
				</Pressable>
			</AppMenu>
		</Animated.View>
	);
}
