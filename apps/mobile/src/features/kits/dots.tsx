import { View } from "react-native";
import { cn } from "@/lib/cn";

/** Which card the row rests on: one dot each, the current one drawn long. */
export function Dots({ at, count }: { at: number; count: number }) {
	return (
		<View
			accessibilityElementsHidden
			className="flex-row items-center justify-center gap-1.5"
			importantForAccessibility="no-hide-descendants"
		>
			{Array.from({ length: count }, (_, i) => (
				<View
					className={cn(
						"h-1.5 rounded-full",
						i === at ? "w-4 bg-accent-ink" : "w-1.5 bg-border"
					)}
					// biome-ignore lint/suspicious/noArrayIndexKey: one dot per position, nothing else to key on.
					key={i}
				/>
			))}
		</View>
	);
}
