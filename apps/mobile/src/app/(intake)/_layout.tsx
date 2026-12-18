import { clearLastNotificationResponse } from "expo-notifications";
import { Stack } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";

const SCREEN_OPTIONS = {
	contentStyle: { backgroundColor: "transparent" },
	gestureEnabled: false,
	headerShown: false,
};

export default function IntakeLayout() {
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the native last-notification response, so a stale tap can't route after intake.
	useEffect(() => {
		if (Platform.OS === "web") {
			return;
		}
		clearLastNotificationResponse();
	}, []);

	return (
		<Stack screenOptions={SCREEN_OPTIONS}>
			<Stack.Screen name="index" />
			<Stack.Screen name="flux" />
		</Stack>
	);
}
