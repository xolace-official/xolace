import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";

/** One side of a wording to settle: the maker's words, or Xolace's in accent. */
export function WordsSide({
	label,
	lines,
	theirs,
}: {
	label: string;
	lines: string[];
	theirs?: boolean;
}) {
	return (
		<View
			className={cn(
				"gap-1 rounded-row p-3",
				theirs ? "bg-accent-wash" : "bg-surface-secondary"
			)}
		>
			<AppText color={theirs ? "accentInk" : "muted"} variant="caption">
				{label}
			</AppText>
			{lines.map((line) => (
				<AppText key={line} variant="callout">
					{line}
				</AppText>
			))}
		</View>
	);
}
