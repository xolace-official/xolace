import { Stack } from "expo-router";
import { useThemeColor } from "heroui-native";
import { useKitPasteAfterSignIn } from "@/features/kits/link/paste/use-kit-paste-prompt";
import { outsideSheet } from "@/lib/root-screen";

const SCREEN_OPTIONS = {
	animation: "fade" as const,
	contentStyle: { backgroundColor: "transparent" },
	headerShown: false,
};

export default function FirstRunLayout() {
	useKitPasteAfterSignIn();
	// "Have a gift code?" (#1027): its code waits on the device for sign-in.
	const giftCode = outsideSheet(useThemeColor("surface"));
	return (
		<Stack screenOptions={SCREEN_OPTIONS}>
			<Stack.Screen name="index" />
			<Stack.Screen name="gift-code" options={giftCode} />
		</Stack>
	);
}
