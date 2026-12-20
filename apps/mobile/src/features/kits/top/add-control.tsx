import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { addControl } from "../kit-page-model";

const CHECK = { android: "check", ios: "checkmark" } as const;

/**
 * Add, in the top block: one tap, no dialog. Once added it reads "In your kits"
 * and opens Your kits; the maker's own kit shows neither (`addControl`). The page is closed while kits are switched off, so this
 * never shows then.
 */
export function AddControl() {
	const control = addControl(useReadyKit());
	const { actions } = useKitPageScreen();
	const ink = useTokenColor("accent-ink");
	if (control === null) {
		return null;
	}
	if (control === "in_your_kits") {
		return (
			<PressScale
				accessibilityLabel={KIT_PAGE.add.inYourKits}
				accessibilityRole="button"
				className="mt-2 flex-row items-center gap-1.5 rounded-full bg-accent-wash px-4 py-2"
				onPress={actions.viewYourKits}
				testID="kit-in-your-kits"
			>
				<Icon color={ink} name={CHECK} size={14} />
				<AppText color="accentInk" variant="callout" weight="semibold">
					{KIT_PAGE.add.inYourKits}
				</AppText>
			</PressScale>
		);
	}
	return (
		<View className="mt-2">
			<GlassButton
				accessibilityLabel={KIT_PAGE.add.button}
				accessibilityRole="button"
				className="h-11 items-center justify-center px-8"
				fill="accent"
				onPress={actions.add}
				testID="kit-add"
			>
				<AppText color="accentForeground" variant="callout" weight="semibold">
					{KIT_PAGE.add.button}
				</AppText>
			</GlassButton>
		</View>
	);
}
