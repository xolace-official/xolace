// PROTOTYPE (#1191): "Your kits". Throwaway.
import { Stack } from "expo-router";
import { COPY } from "@/features/kits-prototype/fixtures";
import { KitsHome } from "@/features/kits-prototype/kits-home";
import { useHeaderOptions } from "@/lib/header-options";

export default function KitsPrototypeRoute() {
	const header = useHeaderOptions();
	return (
		<>
			<Stack.Screen
				options={{ ...header, headerShown: true, title: COPY.title }}
			/>
			<KitsHome />
		</>
	);
}
