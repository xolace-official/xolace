// PROTOTYPE (#987): floating variant switcher, dev builds only. Throwaway.
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { cycleVariant, useVariant, VARIANTS } from "./variant-store";

const ABOVE_TABS = 96;

export function PrototypeSwitcher() {
	const variant = useVariant();
	const insets = useSafeAreaInsets();
	const page = useTokenColor("background");
	if (!__DEV__ || variant === "B") {
		// #986: placement decided; hide #987's pill
		return null;
	}
	const name = VARIANTS.find((v) => v.key === variant)?.name;
	return (
		<View
			className="absolute inset-x-0 items-center"
			pointerEvents="box-none"
			style={{ bottom: insets.bottom + ABOVE_TABS }}
		>
			<View
				className="flex-row items-center gap-1 rounded-full border-2 border-accent bg-foreground px-1.5 py-1"
				testID="prototype-switcher"
			>
				<PressScale
					accessibilityLabel="Previous variant"
					className="p-2"
					onPress={() => cycleVariant(-1)}
				>
					<Icon
						color={page}
						name={{ android: "chevron_left", ios: "chevron.left" }}
						size={14}
						weight="bold"
					/>
				</PressScale>
				<AppText color="background" variant="footnote" weight="bold">
					{`${variant} · ${name}`}
				</AppText>
				<PressScale
					accessibilityLabel="Next variant"
					className="p-2"
					onPress={() => cycleVariant(1)}
				>
					<Icon
						color={page}
						name={{ android: "chevron_right", ios: "chevron.right" }}
						size={14}
						weight="bold"
					/>
				</PressScale>
			</View>
		</View>
	);
}
