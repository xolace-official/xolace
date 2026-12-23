import Delete from "@expo/material-symbols/delete.xml";
import Edit from "@expo/material-symbols/edit.xml";
import Flag from "@expo/material-symbols/flag.xml";
import LightOff from "@expo/material-symbols/light_off.xml";
import Lightbulb from "@expo/material-symbols/lightbulb.xml";
import LinkOff from "@expo/material-symbols/link_off.xml";
import MoreVert from "@expo/material-symbols/more_vert.xml";
import ShareIcon from "@expo/material-symbols/share.xml";
import Storefront from "@expo/material-symbols/storefront.xml";
import { Stack } from "expo-router";
import { Alert } from "react-native";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { type InstalledKit, takeOut } from "../kit-page-model";
import { KIT_REPORTING } from "../report/copy";
import { KIT_SHARE } from "../share/copy";
import { KIT_SUBMIT } from "../submit/copy";

const ICONS =
	process.env.EXPO_OS === "ios"
		? ({
				edit: "pencil",
				more: "ellipsis",
				remix: "square.and.pencil",
				remove: "trash",
				report: "flag",
				send: "square.and.arrow.up",
				shelf: "books.vertical",
				stop: "xmark.circle",
				suggest: "lightbulb",
				suggestOff: "lightbulb.slash",
			} as const)
		: {
				edit: Edit,
				more: MoreVert,
				remix: Edit,
				remove: Delete,
				report: Flag,
				send: ShareIcon,
				shelf: Storefront,
				stop: LinkOff,
				suggest: Lightbulb,
				suggestOff: LightOff,
			};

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

/** Called, not rendered: the native menu reads its actions as direct children. */
const suggestAction = (
	{ offersOff }: InstalledKit,
	setSuggestions: (on: boolean) => void
) => (
	<Stack.Toolbar.MenuAction
		icon={offersOff ? ICONS.suggest : ICONS.suggestOff}
		onPress={() => setSuggestions(offersOff === true)}
	>
		{offersOff ? KIT_PAGE.menu.suggest : KIT_PAGE.menu.suggestOff}
	</Stack.Toolbar.MenuAction>
);

/**
 * The page's ⋯ menu, when there's something in it. Send a link, where they may
 * (#1240), and on a kit of theirs, Put it on the shelf (#1244). On their copy: Make your own from this (#1239), not on a kit they
 * made, which they Edit instead (#1243), or on a delisted one (#1247); Don't suggest from this kit (#1251); and Remove from my kits, disabled while a change to their copy runs
 * (#1236). On a kit of theirs: Take it off the shelf (#1246), or with only a
 * link, Stop sharing. The last two confirm first. On anyone else's: Report this
 * kit (#1247), the one way to it on a card for Android, which has no long press.
 */
export function KitMenu() {
	const { actions, fix, share } = useKitPageScreen();
	const {
		canEdit,
		canRemix,
		canSendFix,
		canShare,
		canSubmit,
		changing,
		delisted,
		installed,
		isMaker,
		neverShared,
		onShelf,
		sharing,
	} = useReadyKit();
	const out = takeOut({ onShelf, sharing });
	if (isMaker && !(canShare || canEdit || canSubmit || installed || out)) {
		return null;
	}
	const taking = out && (out === "shelf" ? KIT_SHARE.offShelf : KIT_SHARE.stop);
	const removing = changing?.kind === "kit";
	const { body, bodyMade, bodyMadeShared, ...removal } = KIT_PAGE.remove;
	const madeBody = neverShared ? bodyMade : bodyMadeShared;
	return (
		<Stack.Toolbar placement="right">
			<Stack.Toolbar.Menu
				accessibilityLabel={KIT_PAGE.menu.more}
				icon={ICONS.more}
			>
				{canShare ? (
					<Stack.Toolbar.MenuAction
						disabled={share.busy}
						icon={ICONS.send}
						onPress={share.send}
					>
						{KIT_SHARE.send}
					</Stack.Toolbar.MenuAction>
				) : null}
				{canSubmit ? (
					<Stack.Toolbar.MenuAction
						icon={ICONS.shelf}
						onPress={actions.putOnShelf}
					>
						{onShelf || delisted ? KIT_SUBMIT.putUpdate : KIT_SUBMIT.put}
					</Stack.Toolbar.MenuAction>
				) : null}
				{canSendFix ? (
					<Stack.Toolbar.MenuAction
						disabled={fix.busy}
						icon={ICONS.shelf}
						onPress={fix.send}
					>
						{KIT_SUBMIT.putUpdate}
					</Stack.Toolbar.MenuAction>
				) : null}
				{canEdit ? (
					<Stack.Toolbar.MenuAction icon={ICONS.edit} onPress={actions.editKit}>
						{KIT_PAGE.menu.edit}
					</Stack.Toolbar.MenuAction>
				) : null}
				{canRemix ? (
					<Stack.Toolbar.MenuAction icon={ICONS.remix} onPress={actions.remix}>
						{KIT_PAGE.menu.makeYourOwn}
					</Stack.Toolbar.MenuAction>
				) : null}
				{installed ? suggestAction(installed, actions.setSuggestions) : null}
				{isMaker ? null : (
					<Stack.Toolbar.MenuAction
						destructive
						icon={ICONS.report}
						onPress={actions.report}
					>
						{KIT_REPORTING.menu}
					</Stack.Toolbar.MenuAction>
				)}
				{taking ? (
					<Stack.Toolbar.MenuAction
						destructive
						icon={ICONS.stop}
						onPress={() => confirmed(taking, actions.stopSharing)}
					>
						{taking.button}
					</Stack.Toolbar.MenuAction>
				) : null}
				{installed ? (
					<Stack.Toolbar.MenuAction
						destructive
						disabled={Boolean(changing)}
						icon={ICONS.remove}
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
