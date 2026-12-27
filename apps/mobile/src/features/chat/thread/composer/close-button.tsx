import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { tap } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";

const CLOSE = { android: "close", ios: "xmark" } as const;

/** The way out of what a bar over the field says. */
export function CloseButton({
	label,
	onPress,
	testID,
}: {
	label: string;
	onPress: () => void;
	testID: string;
}) {
	const muted = useTokenColor("muted");
	return (
		<PressScale
			accessibilityLabel={label}
			className="size-8 items-center justify-center"
			haptic={tap}
			hitSlop={8}
			onPress={onPress}
			testID={testID}
		>
			<Icon color={muted} name={CLOSE} size={14} />
		</PressScale>
	);
}
