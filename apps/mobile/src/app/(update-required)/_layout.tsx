import { Stack } from "expo-router";
import { COPY } from "@/features/care/help/copy";
import { useHeaderOptions } from "@/lib/header-options";

const MESSAGE_OPTIONS = { gestureEnabled: false, headerShown: false };
const HELP_OPTIONS = { headerBackTitle: "Back", title: COPY.title };

/**
 * Open only while this app is below its store's minimum supported version
 * (`rootGate`). Crisis resources sit here too, so they open without an update.
 */
export default function UpdateRequiredLayout() {
	const headerOptions = useHeaderOptions();
	return (
		<Stack screenOptions={headerOptions}>
			<Stack.Screen name="index" options={MESSAGE_OPTIONS} />
			<Stack.Screen name="update-help" options={HELP_OPTIONS} />
		</Stack>
	);
}
