import { router } from "expo-router";
import { YourKitsProvider } from "../mine/your-kits-data";
import type { RemixNotice, YourKitsState } from "../mine/your-kits-model";
import { YourKitsScreen } from "../mine/your-kits-screen";

/** "Your kits" on fixtures: no backend; a row opens nothing, Find a kit goes to Explore. */
export function FixtureYourKits({
	remixed = [],
	state,
}: {
	remixed?: readonly RemixNotice[];
	state: YourKitsState;
}) {
	return (
		<YourKitsProvider
			value={{
				actions: {
					findAKit: () => router.dismissTo("/explore"),
					makeAKit: () => undefined,
					makeFromScratch: () => undefined,
					openKit: () => undefined,
				},
				remixed,
				state,
			}}
		>
			<YourKitsScreen />
		</YourKitsProvider>
	);
}
