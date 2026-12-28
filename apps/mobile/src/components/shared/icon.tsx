import type { SymbolWeight } from "expo-symbols";
import type { ComponentProps } from "react";
import type { ColorValue, StyleProp, ViewStyle } from "react-native";
import { SymbolView } from "./symbol-view";

/**
 * An SF Symbol name, or `{ ios, android }` to draw on Android too (Material
 * Symbols). A bare SF name draws nothing on Android.
 */
export type IconName = ComponentProps<typeof SymbolView>["name"];

interface Props {
	color: ColorValue;
	name: IconName;
	size?: number;
	style?: StyleProp<ViewStyle>;
	weight?: SymbolWeight;
}

const DEFAULT_SIZE = 20;

export function Icon({
	name,
	size = DEFAULT_SIZE,
	color,
	weight = "medium",
	style,
}: Props) {
	return (
		<SymbolView
			accessibilityElementsHidden
			importantForAccessibility="no"
			name={name}
			resizeMode="scaleAspectFit"
			size={size}
			style={[{ height: size, width: size }, style]}
			tintColor={color}
			weight={weight}
		/>
	);
}
