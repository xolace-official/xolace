import type { Ref } from "react";
import type { ViewInstance } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { MAKE_KIT } from "../copy";

const PLUS = { android: "add", ios: "plus" } as const;

/** "Add something else", as each platform's menu opens from it. */
export function AddFace({
	onPress,
	ref,
	...rest
}: {
	onPress?: () => void;
	ref?: Ref<ViewInstance>;
}) {
	const ink = useTokenColor("accent-ink");
	return (
		<PressScale
			{...rest}
			accessibilityLabel={MAKE_KIT.add.open}
			accessibilityRole="button"
			className="flex-row items-center gap-2 py-3"
			haptic={playSoftPress}
			onPress={onPress}
			ref={ref}
			testID="make-kit-add"
		>
			<Icon color={ink} name={PLUS} size={16} />
			<AppText color="accentInk" variant="callout" weight="semibold">
				{MAKE_KIT.add.open}
			</AppText>
		</PressScale>
	);
}
