import type { DevState } from "@/dev/dev-state";
import { AppealScreen } from "../appeal-screen";
import { APPEAL } from "../copy";

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit-appeal",
		options: { headerShown: true, title: APPEAL.title },
		Screen: () => (
			<AppealScreen
				care={false}
				closeCare={() => undefined}
				send={() => undefined}
				sending={false}
			/>
		),
		title: "Ask for another look at a kit",
	},
];
