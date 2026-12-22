import Delete from "@expo/material-symbols/delete.xml";
import Edit from "@expo/material-symbols/edit.xml";
import MoreVert from "@expo/material-symbols/more_vert.xml";
import { Stack } from "expo-router";
import { Alert } from "react-native";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";

const IOS = process.env.EXPO_OS === "ios";

/**
 * The ⋯ menu on their copy of a kit: Make your own from this (#1239), not on a
 * kit they made; and Remove from my kits, behind a confirm (#1236), disabled
 * while a change to their copy runs. Share and Report join it with #1240 and
 * #1247.
 */
export function KitMenu() {
	const { actions } = useKitPageScreen();
	const { changing, isMaker } = useReadyKit();
	const removing = changing?.kind === "kit";
	const ask = () =>
		Alert.alert(
			KIT_PAGE.remove.title,
			isMaker ? KIT_PAGE.remove.bodyMade : KIT_PAGE.remove.body,
			[
				{ style: "cancel", text: KIT_PAGE.remove.cancel },
				{
					onPress: actions.removeKit,
					style: "destructive",
					text: KIT_PAGE.remove.confirm,
				},
			],
			// Android: tapping outside the alert cancels it too.
			{ cancelable: true }
		);
	return (
		<Stack.Toolbar placement="right">
			<Stack.Toolbar.Menu
				accessibilityLabel={KIT_PAGE.menu.more}
				icon={IOS ? "ellipsis" : MoreVert}
			>
				{isMaker ? null : (
					<Stack.Toolbar.MenuAction
						icon={IOS ? "square.and.pencil" : Edit}
						onPress={actions.remix}
					>
						{KIT_PAGE.menu.makeYourOwn}
					</Stack.Toolbar.MenuAction>
				)}
				<Stack.Toolbar.MenuAction
					destructive
					disabled={Boolean(changing)}
					icon={IOS ? "trash" : Delete}
					onPress={ask}
				>
					{removing ? KIT_PAGE.menu.removing : KIT_PAGE.menu.remove}
				</Stack.Toolbar.MenuAction>
			</Stack.Toolbar.Menu>
		</Stack.Toolbar>
	);
}
