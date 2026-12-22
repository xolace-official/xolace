import { router } from "expo-router";
import { YourKitsProvider } from "../mine/your-kits-data";
import type { YourKitsState } from "../mine/your-kits-model";
import { YourKitsScreen } from "../mine/your-kits-screen";

/** "Your kits" on fixtures: no backend; a row opens nothing, Find a kit goes to Explore. */
export function FixtureYourKits({ state }: { state: YourKitsState }) {
	return (
		<YourKitsProvider
			value={{
				actions: {
					findAKit: () => router.dismissTo("/explore"),
					makeAKit: () => undefined,
					openKit: () => undefined,
				},
				state,
			}}
		>
			<YourKitsScreen />
		</YourKitsProvider>
	);
}
