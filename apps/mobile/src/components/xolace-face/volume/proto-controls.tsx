// DEV ONLY: chip rows for the Flux bench (xolace://proto-flux).
import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";

interface ChipsProps<T extends string | number> {
	label: string;
	onChange: (value: T) => void;
	options: readonly T[];
	value: T;
}

export function Chips<T extends string | number>({
	label,
	options,
	value,
	onChange,
}: ChipsProps<T>) {
	return (
		<View className="gap-2">
			<AppText className="text-muted" variant="footnote">
				{label}
			</AppText>
			<View className="flex-row flex-wrap gap-2">
				{options.map((option) => (
					<Chip
						key={String(option)}
						label={String(option)}
						on={option === value}
						onPress={() => onChange(option)}
					/>
				))}
			</View>
		</View>
	);
}

interface ChipProps {
	label: string;
	on: boolean;
	onPress: () => void;
}

function Chip({ label, on, onPress }: ChipProps) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ selected: on }}
			className={cn(
				"min-h-11 min-w-11 items-center justify-center rounded-row px-3 py-1.5",
				on ? "bg-foreground" : "bg-foreground/10"
			)}
			onPress={onPress}
		>
			<AppText
				className={on ? "text-background" : "text-foreground"}
				variant="callout"
			>
				{label}
			</AppText>
		</Pressable>
	);
}
