import type { DevState } from "@/dev/dev-state";
import { AppealProvider } from "../appeal-data";
import { AppealScreen } from "../appeal-screen";
import { APPEAL } from "../copy";

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit-appeal",
		options: { headerShown: true, title: APPEAL.title },
		Screen: () => (
			<AppealProvider
				value={{
					actions: { closeCare: () => undefined, send: () => undefined },
					state: { care: false, sending: false },
				}}
			>
				<AppealScreen />
			</AppealProvider>
		),
		title: "Ask for another look at a kit",
	},
];
