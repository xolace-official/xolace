import { router } from "expo-router";
import type { KitPageState } from "../kit-page-data";
import { KitPageProvider } from "../kit-page-data";
import { KitPageScreen } from "../kit-page-screen";

/** The kit page on fixtures: no backend, and only the crisis link goes anywhere. */
export function FixtureKitPage({ state }: { state: KitPageState }) {
	return (
		<KitPageProvider
			value={{
				actions: {
					getHelp: () => router.push("/crisis-resources"),
				},
				state,
			}}
		>
			<KitPageScreen />
		</KitPageProvider>
	);
}
