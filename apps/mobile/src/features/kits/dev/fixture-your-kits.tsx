import { router } from "expo-router";
import { YourKitsProvider } from "../mine/your-kits-data";
import type { RemixNotice, YourKitsState } from "../mine/your-kits-model";
import { YourKitsScreen } from "../mine/your-kits-screen";

/** "Your kits" on fixtures: no backend; a row opens nothing, Find a kit goes to the shelf. */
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
					findAKit: () => router.push("/kits/shelf"),
					makeAKit: () => undefined,
					makeFromScratch: () => undefined,
					openKit: () => undefined,
					openUpdate: () => undefined,
				},
				remixed,
				state,
			}}
		>
			<YourKitsScreen />
		</YourKitsProvider>
	);
}
