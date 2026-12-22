import { ScrollView } from "react-native";
import type { DevState } from "@/dev/dev-state";
import { KitLinkSheet, PasteKitLinkRow } from "../paste/paste-kit-link";

const PASTE = { offered: true, paste: () => undefined, refused: true };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit-paste-refused",
		options: { headerShown: true, title: "" },
		Screen: () => (
			<ScrollView contentInsetAdjustmentBehavior="automatic">
				<PasteKitLinkRow onPaste={PASTE.paste} refused />
			</ScrollView>
		),
		title: "Got a kit link? under a gift code, after pasting something else",
	},
	{
		id: "kit-link-refused",
		Screen: () => <KitLinkSheet kit={PASTE} onClose={() => undefined} />,
		title: "Got a kit link? on its own, after pasting something else",
	},
	{
		id: "kit-link-opened-again",
		Screen: () => (
			<KitLinkSheet
				kit={{ ...PASTE, offered: false, refused: false }}
				onClose={() => undefined}
			/>
		),
		title: "Got a kit link? opened again, with no Paste button",
	},
];
