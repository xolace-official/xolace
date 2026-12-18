import { createContext, use, useCallback, useMemo, useState } from "react";
import {
	type LayoutChangeEvent,
	Pressable,
	type PressableProps,
	View,
	type ViewProps,
} from "react-native";
import Animated, {
	type AnimatedProps,
	useAnimatedStyle,
	useSharedValue,
	type WithTimingConfig,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import type { WithSpringConfig } from "react-native-reanimated/lib/typescript/animation/spring";
import { cn } from "@/lib/cn";

interface ItemMeasurements {
	height: number;
	width: number;
	x: number;
}

interface ContextValue {
	measurements: Record<string, ItemMeasurements>;
	onValueChange: (value: string) => void;
	setMeasurements: (key: string, measurements: ItemMeasurements) => void;
	value: string;
}

const SegmentedControlContext = createContext<ContextValue>({
	measurements: {},
	onValueChange: () => undefined,
	setMeasurements: () => undefined,
	value: "",
});

type RootProps = ViewProps & {
	value: string;
	onValueChange: (value: string) => void;
	className?: string;
};

function SegmentedControlRoot({
	value,
	onValueChange,
	className,
	children,
	...props
}: RootProps) {
	const [measurements, setMeasurementsState] = useState<
		Record<string, ItemMeasurements>
	>({});

	// biome-ignore lint/plugin/no-manual-memo: in the Context Provider value's deps.
	const setMeasurements = useCallback((key: string, next: ItemMeasurements) => {
		setMeasurementsState((prev) => ({ ...prev, [key]: next }));
	}, []);

	// biome-ignore lint/plugin/no-manual-memo: Context Provider value.
	const contextValue = useMemo(
		() => ({ measurements, onValueChange, setMeasurements, value }),
		[value, onValueChange, measurements, setMeasurements]
	);

	return (
		<SegmentedControlContext value={contextValue}>
			<View className={cn("flex-row", className)} {...props}>
				{children}
			</View>
		</SegmentedControlContext>
	);
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type ItemProps = AnimatedProps<PressableProps> & {
	value: string;
	className?: string;
};

function SegmentedControlItem({
	value,
	className,
	onPress,
	...props
}: ItemProps) {
	const {
		onValueChange,
		setMeasurements,
		value: activeValue,
	} = use(SegmentedControlContext);
	const isActive = activeValue === value;

	const handleLayout = (event: LayoutChangeEvent) => {
		const { width, height, x } = event.nativeEvent.layout;
		setMeasurements(value, { height, width, x });
	};

	const handlePress: PressableProps["onPress"] = (event) => {
		onValueChange(value);
		// AnimatedProps<PressableProps>["onPress"] also allows a SharedValue,
		// but callers only ever pass a plain function here.
		(onPress as PressableProps["onPress"])?.(event);
	};

	return (
		<AnimatedPressable
			accessibilityRole="radio"
			accessibilityState={{ selected: isActive }}
			className={className}
			onLayout={handleLayout}
			onPress={handlePress}
			{...props}
		/>
	);
}

type IndicatorProps = AnimatedProps<ViewProps> & {
	className?: string;
	animationConfig?:
		| { type: "timing"; config?: WithTimingConfig }
		| { type: "spring"; config?: WithSpringConfig };
};

const DEFAULT_ANIMATION_CONFIG: IndicatorProps["animationConfig"] = {
	type: "spring",
};

function SegmentedControlIndicator({
	className,
	style,
	animationConfig = DEFAULT_ANIMATION_CONFIG,
	...props
}: IndicatorProps) {
	const { value, measurements } = use(SegmentedControlContext);
	const activeMeasurements = measurements[value];
	const hasMeasured = useSharedValue(false);
	const reanimatedConfig = animationConfig?.config;

	const animatedStyle = useAnimatedStyle(() => {
		if (!activeMeasurements) {
			return { height: 0, left: 0, opacity: 0, width: 0 };
		}

		if (!hasMeasured.get()) {
			hasMeasured.set(true);
			return {
				height: activeMeasurements.height,
				left: activeMeasurements.x,
				opacity: 1,
				width: activeMeasurements.width,
			};
		}

		return {
			height:
				animationConfig?.type === "timing"
					? withTiming(
							activeMeasurements.height,
							reanimatedConfig as WithTimingConfig
						)
					: withSpring(
							activeMeasurements.height,
							reanimatedConfig as WithSpringConfig
						),
			left:
				animationConfig?.type === "timing"
					? withTiming(
							activeMeasurements.x,
							reanimatedConfig as WithTimingConfig
						)
					: withSpring(
							activeMeasurements.x,
							reanimatedConfig as WithSpringConfig
						),
			opacity: 1,
			width:
				animationConfig?.type === "timing"
					? withTiming(
							activeMeasurements.width,
							reanimatedConfig as WithTimingConfig
						)
					: withSpring(
							activeMeasurements.width,
							reanimatedConfig as WithSpringConfig
						),
		};
	});

	return (
		<Animated.View
			className={cn("absolute", className)}
			style={[animatedStyle, style]}
			{...props}
		/>
	);
}

SegmentedControlRoot.displayName = "SegmentedControl";
SegmentedControlItem.displayName = "SegmentedControl.Item";
SegmentedControlIndicator.displayName = "SegmentedControl.Indicator";

export const SegmentedControl = Object.assign(SegmentedControlRoot, {
	Indicator: SegmentedControlIndicator,
	Item: SegmentedControlItem,
});
