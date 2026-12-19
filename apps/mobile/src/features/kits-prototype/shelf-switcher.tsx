// PROTOTYPE (#1192): floating switcher for the shelf or the kit page, dev builds only.
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { cycle, type Dimension, useShelf, variantName } from "./shelf-store";

export function ShelfSwitcher({
	dim,
	bottom = 24,
}: {
	dim: Dimension;
	bottom?: number;
}) {
	const s = useShelf();
	const insets = useSafeAreaInsets();
	const page = useTokenColor("background");
	if (!__DEV__) {
		return null;
	}
	const key = s[dim];
	const label = `${dim === "shelf" ? "Shelf" : "Kit page"} ${key} · ${variantName(dim, key)}`;
	const arrow = (step: 1 | -1) => (
		<PressScale
			accessibilityLabel={step === 1 ? "Next variant" : "Previous variant"}
			className="p-2"
			onPress={() => cycle(dim, step)}
		>
			<Icon
				color={page}
				name={
					step === 1
						? { android: "chevron_right", ios: "chevron.right" }
						: { android: "chevron_left", ios: "chevron.left" }
				}
				size={14}
				weight="bold"
			/>
		</PressScale>
	);
	return (
		<View
			className="absolute inset-x-0 items-center"
			pointerEvents="box-none"
			style={{ bottom: insets.bottom + bottom }}
		>
			<View
				className="flex-row items-center gap-1 rounded-full border-2 border-accent bg-foreground px-1.5 py-1"
				testID="prototype-switcher"
			>
				{arrow(-1)}
				<AppText color="background" variant="footnote" weight="bold">
					{label}
				</AppText>
				{arrow(1)}
			</View>
		</View>
	);
}
