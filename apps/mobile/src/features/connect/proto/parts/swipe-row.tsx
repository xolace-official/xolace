// PROTOTYPE (throwaway, #1275). A row's swipe actions, the way iOS 26 Messages and Telegram draw
// them: while the row slides it lifts into a rounded card, and its actions are round buttons
// that grow in beside it as the row travels (no labels, as in Messages: they crowded the hairline
// above). The lifted row drops its own hairline. Reveal, then tap. One open row. With `full`, a
// long pull fires the outermost action on release (iOS Mail's full swipe; see swipe-actions).
import { createContext, type ReactNode, use, useRef, useState } from "react";
import { View } from "react-native";
import ReanimatedSwipeable, {
	type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { cn } from "@/lib/cn";
import { playSoftPress, tap } from "@/lib/haptics";
import { Actions, SLOT, type SwipeAction } from "./swipe-actions";

export type { SwipeAction } from "./swipe-actions";

const Lifted = createContext(false);
/** True while this row is swiped open: its hairline hides inside the lifted card. */
export const useLifted = () => use(Lifted);

let open: SwipeableMethods | null = null;
export const closeOpenRow = () => {
	open?.close();
	open = null;
};

export function SwipeRow({
	leading = [],
	trailing = [],
	full = false,
	children,
}: {
	leading?: SwipeAction[];
	trailing?: SwipeAction[];
	/** A pull past the arm point fires the outermost action on release. */
	full?: boolean;
	children: ReactNode;
}) {
	const ref = useRef<SwipeableMethods | null>(null);
	const [lifted, setLifted] = useState(false);
	const armed = useRef<"leading" | "trailing" | null>(null);
	const arm = (side: "leading" | "trailing") => (on: boolean) => {
		armed.current = on ? side : null;
		if (on) {
			tap();
		}
	};
	const fire = () => {
		const side = armed.current;
		armed.current = null;
		const a = side === "leading" ? leading[0] : trailing.at(-1);
		if (a) {
			ref.current?.close();
			a.onPress();
		}
	};
	const press = (a: SwipeAction) => {
		playSoftPress();
		ref.current?.close();
		a.onPress();
	};
	return (
		<ReanimatedSwipeable
			friction={full ? 1 : 1.6}
			leftThreshold={SLOT / 2}
			onSwipeableClose={() => setLifted(false)}
			onSwipeableOpenStartDrag={() => setLifted(true)}
			onSwipeableWillOpen={() => {
				if (armed.current) {
					fire();
					return;
				}
				if (open !== ref.current) {
					open?.close();
				}
				open = ref.current;
			}}
			overshootFriction={full ? 1 : 6}
			ref={ref}
			renderLeftActions={
				leading.length > 0
					? (progress, translation) => (
							<Actions
								actions={leading}
								onArm={full ? arm("leading") : undefined}
								onPress={press}
								progress={progress}
								side="leading"
								translation={translation}
							/>
						)
					: undefined
			}
			renderRightActions={
				trailing.length > 0
					? (progress, translation) => (
							<Actions
								actions={trailing}
								onArm={full ? arm("trailing") : undefined}
								onPress={press}
								progress={progress}
								side="trailing"
								translation={translation}
							/>
						)
					: undefined
			}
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
