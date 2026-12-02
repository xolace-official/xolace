// PROTOTYPE (#987): variant B's Make tab. Throwaway.
import { Stack } from "expo-router";
import { useLargeHeaderOptions } from "@/lib/navigation-options";

const OPTIONS = { title: "Your pieces" };

export default function MakeLayout() {
	const largeHeaderOptions = useLargeHeaderOptions();
	return (
		<Stack screenOptions={largeHeaderOptions}>
			<Stack.Screen name="index" options={OPTIONS} />
		</Stack>
	);
}
