import { router, Stack } from "expo-router";
import { useNavigationState } from "expo-router/react-navigation";
import { WidgetSetupData } from "@/features/settings/widget/widget-setup-data";
import { WidgetSetupScreen } from "@/features/settings/widget/widget-setup-screen";
import { playSoftPress } from "@/lib/haptics";

export default function WidgetRoute() {
	return (
		<WidgetSetupData>
			<BackWhenFirst />
			<WidgetSetupScreen />
		</WidgetSetupData>
	);
}

/**
 * Achievements opens this page straight from a locked badge, so it can be the
 * settings stack's first screen, which has no native back button on iOS
 * (Android draws its own). Same control as Settings' home.
 */
function BackWhenFirst() {
	const first = useNavigationState((s) => s.index === 0);
	if (!first || process.env.EXPO_OS !== "ios") {
		return null;
	}
	return (
		<Stack.Toolbar placement="left">
			<Stack.Toolbar.Button
				accessibilityLabel="Back"
				icon="chevron.left"
				onPress={() => {
					playSoftPress();
					router.back();
				}}
			/>
		</Stack.Toolbar>
	);
}
