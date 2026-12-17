import { clearLastNotificationResponse } from "expo-notifications";
import { Stack } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { notePromptDue } from "@/features/gifts/link/pending-gift";

const SCREEN_OPTIONS = {
	contentStyle: { backgroundColor: "transparent" },
	gestureEnabled: false,
	headerShown: false,
};

export default function IntakeLayout() {
	// Onboarding is under way: ask "Have a gift code?" once it finishes (#1027).
	useEffect(() => notePromptDue(), []);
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
