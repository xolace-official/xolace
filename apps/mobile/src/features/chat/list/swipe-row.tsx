import { type ReactNode, useRef, useState } from "react";
import { View } from "react-native";
import ReanimatedSwipeable, {
	type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { ReduceMotion } from "react-native-reanimated";
import { cn } from "@/lib/cn";
import { playSoftPress, tap } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { type Act, canDo, type IconAct } from "../acts/acts";
import { Lifted } from "../lined";
import { Rail, type Side, SLOT } from "./swipe-rail";
import type { OpenRow } from "./use-open-row";

const DRAG_FROM = 10;
/** Leaves a swipe that way to the screen: its way back. */
const NEVER = Number.MAX_SAFE_INTEGER;

/**
 * A row that slides off its round buttons, as in iOS 26's Messages. `leading` is under the start
 * of it and `trailing` under its end, each from left to right. Pulled far enough, it does the
 * outermost as they let go. While the server can't do that one, the row goes no further than its
 * buttons, so that a long pull never looks as if it worked.
 */
export function SwipeRow({
	children,
	connected,
	leading = [],
	onAct,
	openRow,
	trailing,
}: {
	children: ReactNode;
	connected: boolean;
	leading?: IconAct[];
	onAct: (act: Act) => void;
	openRow: OpenRow;
	trailing: IconAct[];
}) {
	const row = useRef<SwipeableMethods | null>(null);
	const armed = useRef<IconAct | null>(null);
	const reduced = useEffectiveReducedMotion();
	const [lifted, setLifted] = useState(false);
	const outermost = { leading: leading[0], trailing: trailing.at(-1) };
	const pulls = (side: Side) => {
		const act = outermost[side];
		return act !== undefined && canDo(act, connected);
	};
	const run = (act: IconAct) => {
		row.current?.close();
		onAct(act);
	};
	const rail =
		(side: Side, acts: IconAct[]) =>
		(
			progress: Parameters<typeof Rail>[0]["progress"],
			translation: Parameters<typeof Rail>[0]["translation"]
		) => (
			<Rail
				acts={acts}
				connected={connected}
				onArm={(on) => {
					armed.current = (on && outermost[side]) || null;
					if (on) {
						tap();
					}
				}}
				onPress={(act) => {
					playSoftPress();
					run(act);
				}}
				progress={progress}
				pulls={pulls(side)}
				shown={lifted}
				side={side}
				translation={translation}
			/>
		);
	return (
		<ReanimatedSwipeable
			animationOptions={{
				reduceMotion: reduced ? ReduceMotion.Always : ReduceMotion.Never,
			}}
			dragOffsetFromLeft={leading.length > 0 || lifted ? DRAG_FROM : NEVER}
			friction={1}
			leftThreshold={SLOT / 2}
			onSwipeableClose={() => setLifted(false)}
			onSwipeableOpenStartDrag={() => setLifted(true)}
			onSwipeableWillOpen={() => {
				const act = armed.current;
				armed.current = null;
				if (act) {
					run(act);
				} else if (row.current) {
					openRow.opened(row.current);
				}
			}}
			overshootLeft={pulls("leading")}
			overshootRight={pulls("trailing")}
			ref={row}
			renderLeftActions={
				leading.length > 0 ? rail("leading", leading) : undefined
			}
			renderRightActions={rail("trailing", trailing)}
			rightThreshold={SLOT / 2}
		>
			<View className={cn(lifted && "overflow-hidden rounded-[26px]")}>
				<Lifted value={lifted}>{children}</Lifted>
				{lifted ? (
					<View
						className="absolute inset-0 bg-foreground/6"
						pointerEvents="none"
					/>
				) : null}
			</View>
		</ReanimatedSwipeable>
	);
}
