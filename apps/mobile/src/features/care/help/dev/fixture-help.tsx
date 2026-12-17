import { useState } from "react";
import { goBack } from "@/components/shared/back-button";
import { FIXTURE_LAST_UPDATED } from "@/features/care/help/dev/fixtures";
import {
	HelpProvider,
	type HelpScreenData,
} from "@/features/care/help/help-data";
import { type HelpChoice, helpView } from "@/features/care/help/help-model";
import { HelpScreen } from "@/features/care/help/help-screen";
import { HelpPanel } from "@/features/care/help/panel/help-panel";

const noop = () => undefined;

export function FixtureHelp({
	choice: start,
	notice = null,
	panel = false,
}: {
	choice: HelpChoice;
	/** Said inline: help above the app lock. */
	notice?: string | null;
	/** Drawn as the lock's panel, with its own header and close. */
	panel?: boolean;
}) {
	const [choice, setChoice] = useState(start);
	const value: HelpScreenData = {
		actions: {
			callEmergency: noop,
			choose: setChoice,
			openLine: noop,
			reportError: noop,
		},
		state: {
			choice,
			lastUpdated: FIXTURE_LAST_UPDATED,
			notice,
			view: helpView(choice),
		},
	};
	return (
		<HelpProvider value={value}>
			{panel ? <HelpPanel onClose={goBack} /> : <HelpScreen />}
		</HelpProvider>
	);
}
