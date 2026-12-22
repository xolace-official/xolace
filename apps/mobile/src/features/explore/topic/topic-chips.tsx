import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { FilterChip } from "@/components/shared/filter-chip";
import { LinearGradient } from "@/components/shared/styled";
import { clearOf } from "@/design/clear-of";
import { COPY, type TopicFilter } from "@/features/explore/copy";
import { PIN_AT, TOPIC } from "@/features/explore/explore-style";
import { useTokenColors } from "@/lib/use-token-color";

const C = TOPIC.chips;

export function TopicChips({
	value,
	onChange,
	y,
	pinned,
}: {
	value: TopicFilter;
	onChange: (v: TopicFilter) => void;
	y: SharedValue<number>;
	pinned: boolean;
}) {
	const [page] = useTokenColors(["background"]);
	const pin = useAnimatedStyle(() => ({
		transform: [{ translateY: Math.max(0, y.get() - PIN_AT) }],
	}));
	const r = pinned ? 0 : TOPIC.sheetR;
	return (
		<Animated.View
			accessibilityLabel={COPY.show}
			className="z-2 flex-row border-continuous bg-background"
			role="group"
			style={[
				{
					borderTopLeftRadius: r,
					borderTopRightRadius: r,
					gap: C.gap,
					paddingBottom: C.bottom,
					paddingHorizontal: C.x,
					paddingTop: C.top,
				},
				pin,
			]}
		>
			{COPY.chips.map((c) => (
				<FilterChip
					key={c.id}
					label={c.label}
					on={value === c.id}
					onPress={() => onChange(c.id)}
				/>
			))}
			{pinned ? (
				<LinearGradient
					className="absolute inset-x-0"
					colors={[page, clearOf(page)]}
					pointerEvents="none"
					style={{ bottom: -C.fade, height: C.fade }}
				/>
			) : null}
		</Animated.View>
	);
}
