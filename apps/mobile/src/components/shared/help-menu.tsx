import Feedback from "@expo/material-symbols/feedback.xml";
import Help from "@expo/material-symbols/help.xml";
import MoreVert from "@expo/material-symbols/more_vert.xml";
import { Stack } from "expo-router";
import type { HelpMenuActions } from "@/lib/help-menu/use-help-menu";

const IOS = process.env.EXPO_OS === "ios";

const COPY = {
	help: "Help",
	more: "More",
	report: "Report a problem",
} as const;

/**
 * The ⋯ menu at the top right of a screen's native header (#1067): Help and
 * Report a problem, on the native toolbar menu as Kindling's is. Render it
 * inside the screen; the route hands it `useHelpMenu(topic)`'s actions, so a
 * screen's parts never open the browser or the sheet themselves.
 */
export function HelpMenu({ onHelp, onReport }: HelpMenuActions) {
	return (
		<Stack.Toolbar placement="right">
			<Stack.Toolbar.Menu
				accessibilityLabel={COPY.more}
				icon={IOS ? "ellipsis" : MoreVert}
			>
				<Stack.Toolbar.MenuAction
					icon={IOS ? "questionmark.circle" : Help}
					onPress={onHelp}
				>
					{COPY.help}
				</Stack.Toolbar.MenuAction>
				<Stack.Toolbar.MenuAction
					icon={IOS ? "exclamationmark.bubble" : Feedback}
					onPress={onReport}
				>
					{COPY.report}
				</Stack.Toolbar.MenuAction>
			</Stack.Toolbar.Menu>
		</Stack.Toolbar>
	);
}
