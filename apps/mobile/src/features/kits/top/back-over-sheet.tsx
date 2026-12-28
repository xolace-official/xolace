import { Stack, useRoute } from "expo-router";
import { useNavigationState } from "expo-router/react-navigation";
import { goBack } from "@/components/shared/back-button";
import { playSoftPress } from "@/lib/haptics";

/** The sheet a Xolacer's page is on. */
const SHEET = "xolacers";

/**
 * Over the sheet of a Xolacer's page, iOS shows a kit as a sheet too, whose bar has no Back of
 * its own. Android's always does.
 */
export function BackOverSheet() {
	const { key } = useRoute();
	const over = useNavigationState(({ routes }) => {
		const sheet = routes.findIndex(({ name }) => name === SHEET);
		return sheet !== -1 && sheet < routes.findIndex((r) => r.key === key);
	});
	if (!over || process.env.EXPO_OS !== "ios") {
		return null;
	}
	return (
		<Stack.Toolbar placement="left">
			<Stack.Toolbar.Button
				accessibilityLabel="Back"
				icon="chevron.left"
				onPress={() => {
					playSoftPress();
					goBack();
				}}
			/>
		</Stack.Toolbar>
	);
}
