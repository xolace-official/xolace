import type { StyleProp, ViewStyle } from "react-native";

export interface Choice<T extends string> {
	id: T;
	label: string;
}

export interface ChoiceProps<T extends string> {
	onChange: (value: T) => void;
	options: readonly Choice<T>[];
	value: T;
}

export type SegmentedProps<T extends string> = ChoiceProps<T> & {
	style?: StyleProp<ViewStyle>;
	className?: string;
	haptic?: () => void;
};

export const labelOf = <T extends string>(
	options: readonly Choice<T>[],
	value: T
): string => options.find((o) => o.id === value)?.label ?? value;
