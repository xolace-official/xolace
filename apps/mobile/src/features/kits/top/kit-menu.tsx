import Delete from "@expo/material-symbols/delete.xml";
import Edit from "@expo/material-symbols/edit.xml";
import LinkOff from "@expo/material-symbols/link_off.xml";
import MoreVert from "@expo/material-symbols/more_vert.xml";
import ShareIcon from "@expo/material-symbols/share.xml";
import { Stack } from "expo-router";
import { Alert } from "react-native";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { KIT_SHARE } from "../share/copy";

const IOS = process.env.EXPO_OS === "ios";

interface Confirm {
	body: string;
	cancel: string;
	confirm: string;
	title: string;
}

const confirmed = (copy: Confirm, onPress: () => void) =>
	Alert.alert(
		copy.title,
		copy.body,
		[
			{ style: "cancel", text: copy.cancel },
			{ onPress, style: "destructive", text: copy.confirm },
		],
		// Android: tapping outside the alert cancels it too.
		{ cancelable: true }
	);

/**
 * The page's ⋯ menu, when there's something in it. Send a link, where they may
 * (#1240). On their copy: Make your own from this (#1239), not on a kit they
 * made; and Remove from my kits, disabled while a change to their copy runs
 * (#1236). On a kit of theirs with a link: Stop sharing. The last two confirm
 * first. Report joins with #1247.
 */
export function KitMenu() {
	const { actions, share } = useKitPageScreen();
	const { canShare, changing, installed, isMaker, neverShared, sharing } =
		useReadyKit();
	if (!(canShare || installed || sharing)) {
		return null;
	}
	const removing = changing?.kind === "kit";
	const { body, bodyMade, bodyMadeShared, ...removal } = KIT_PAGE.remove;
	const madeBody = neverShared ? bodyMade : bodyMadeShared;
	return (
		<Stack.Toolbar placement="right">
			<Stack.Toolbar.Menu
				accessibilityLabel={KIT_PAGE.menu.more}
				icon={IOS ? "ellipsis" : MoreVert}
			>
				{canShare ? (
					<Stack.Toolbar.MenuAction
						disabled={share.busy}
						icon={IOS ? "square.and.arrow.up" : ShareIcon}
						onPress={share.send}
					>
						{KIT_SHARE.send}
					</Stack.Toolbar.MenuAction>
				) : null}
				{installed && !isMaker ? (
					<Stack.Toolbar.MenuAction
						icon={IOS ? "square.and.pencil" : Edit}
						onPress={actions.remix}
					>
						{KIT_PAGE.menu.makeYourOwn}
					</Stack.Toolbar.MenuAction>
				) : null}
				{sharing ? (
					<Stack.Toolbar.MenuAction
						destructive
						icon={IOS ? "xmark.circle" : LinkOff}
						onPress={() => confirmed(KIT_SHARE.stop, actions.stopSharing)}
					>
						{KIT_SHARE.stop.button}
					</Stack.Toolbar.MenuAction>
				) : null}
				{installed ? (
					<Stack.Toolbar.MenuAction
						destructive
						disabled={Boolean(changing)}
						icon={IOS ? "trash" : Delete}
						onPress={() =>
							confirmed(
								{ ...removal, body: isMaker ? madeBody : body },
								actions.removeKit
							)
						}
					>
						{removing ? KIT_PAGE.menu.removing : KIT_PAGE.menu.remove}
					</Stack.Toolbar.MenuAction>
				) : null}
			</Stack.Toolbar.Menu>
		</Stack.Toolbar>
	);
}
