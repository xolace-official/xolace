import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";

/** A style on the sheet (#1001); tapping it takes it off. */
export function StyleChip({
	label,
	onRemove,
	small = false,
}: {
	label: string;
	onRemove: () => void;
	small?: boolean;
}) {
	const muted = useTokenColor("muted");
	return (
		<PressScale
			accessibilityLabel={C.sectionsSheet.removeStyle(label)}
			className={cn(
				"flex-row items-center gap-1.5 rounded-full bg-surface",
				small ? "px-2.5 py-1" : "px-3 py-1.5"
			)}
			onPress={onRemove}
		>
			<AppText color="muted" variant={small ? "caption" : "footnote"}>
				{label}
			</AppText>
			<Icon
				color={muted}
				name={{ android: "close", ios: "xmark" }}
				size={small ? 8 : 9}
				weight="semibold"
			/>
		</PressScale>
	);
}
