import { View } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { type Counts, shortCount } from "../counts";
import { POP } from "./reactions";

/** Under an announcement: how many reacted, never who. A screen reader hears it with the card. */
export function ReactionCounts({ counts }: { counts?: Counts }) {
	const reduced = useEffectiveReducedMotion();
	const { others = 0, shown = [] } = counts ?? {};
	return (
		<LayoutAnimationConfig skipEntering>
			{shown.length > 0 ? (
				<View
					accessibilityElementsHidden
					className="flex-row flex-wrap items-center gap-1.5 pt-1.5"
					importantForAccessibility="no-hide-descendants"
					testID="reaction-counts"
				>
					{shown.map(({ count, emoji, mine }) => (
						<Animated.View
							className={cn(
								"min-h-7 flex-row items-center gap-1 rounded-full border px-2.5 py-0.5",
								mine
									? "border-accent bg-accent-wash"
									: "border-transparent bg-surface-secondary"
							)}
							entering={reduced ? undefined : POP}
							key={emoji}
						>
							<AppText variant="footnote">{emoji}</AppText>
							<AppText
								color={mine ? "accentInk" : "muted"}
								variant="footnote"
								weight="semibold"
							>
								{shortCount(count)}
							</AppText>
						</Animated.View>
					))}
					{others > 0 ? (
						<AppText className="px-1" color="muted" variant="footnote">
							+{shortCount(others)}
						</AppText>
					) : null}
				</View>
			) : null}
		</LayoutAnimationConfig>
	);
}
