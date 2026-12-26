import { HelpData } from "../help-data";
import { HelpPanel } from "./help-panel";

/** Crisis help from the lock screen: drawn inside the lock's cover, never a route. */
export const lockHelp = (close: () => void) => (
	<HelpData from="app_lock" says="inline">
		<HelpPanel onClose={close} />
	</HelpData>
);
