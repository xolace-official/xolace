import { router } from "expo-router";
import type { KitPageState } from "../kit-page-data";
import { KitPageProvider } from "../kit-page-data";
import { KitPageScreen } from "../kit-page-screen";
import { NO_SHARE } from "./fixtures";

/** The kit page on fixtures: no backend; only the crisis link and Your kits go anywhere. */
export function FixtureKitPage({ state }: { state: KitPageState }) {
	return (
		<KitPageProvider
			value={{
				actions: {
					add: () => undefined,
					appeal: () => undefined,
					blockMaker: () => undefined,
					didIt: () => undefined,
					editItem: () => undefined,
					editKit: () => undefined,
					fillReachOut: () => undefined,
					getHelp: () => router.push("/crisis-resources"),
					openItem: () => undefined,
					openMaker: () => undefined,
					openRemix: () => undefined,
					putOnShelf: () => undefined,
					reachOut: () => undefined,
					remix: () => undefined,
					removeItem: () => undefined,
					removeKit: () => undefined,
					report: () => undefined,
					restoreItem: () => undefined,
					setSuggestions: () => undefined,
					setTimerMinutes: () => undefined,
					startTimer: () => undefined,
					stopSharing: () => undefined,
					takeBack: () => undefined,
					takeMakers: () => undefined,
					unblockMaker: () => undefined,
					viewYourKits: () => router.push("/kits"),
				},
				fix: NO_SHARE,
				share: NO_SHARE,
				state,
			}}
		>
			<KitPageScreen />
		</KitPageProvider>
	);
}
