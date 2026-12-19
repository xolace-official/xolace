// PROTOTYPE (#1192) kit page 4: the ⋯ menu as a native menu (expo-ui-examples, Bluesky's
// anchored menu) in place of the action sheet pages 1–3 use.
import { router, Stack } from "expo-router";
import { Alert } from "react-native";
import type { ShelfKit } from "./shelf-fixtures";
import { confirmBlock, reportKit } from "./shelf-parts";
import { toggleInstall, useShelf } from "./shelf-store";

export function KitMenuNative({ kit }: { kit: ShelfKit }) {
	const gone = () => router.back();
	const { installed } = useShelf();
	const remove = () =>
		Alert.alert(
			`Remove ${kit.name}?`,
			"Its items stop being your tools. Anything you changed in them goes too.",
			[
				{ style: "cancel", text: "Keep it" },
				{
					onPress: () => toggleInstall(kit.id),
					style: "destructive",
					text: "Remove",
				},
			]
		);
	return (
		<Stack.Toolbar placement="right">
			<Stack.Toolbar.Menu accessibilityLabel="More" icon="ellipsis">
				<Stack.Toolbar.MenuAction
					icon="square.and.arrow.up"
					onPress={() => Alert.alert("Send a link", "Opens the share sheet.")}
				>
					Send a link
				</Stack.Toolbar.MenuAction>
				<Stack.Toolbar.MenuAction
					icon="wand.and.stars"
					onPress={() =>
						Alert.alert("Remix", "Opens the kit maker from this kit (#1191).")
					}
				>
					Make your own from this
				</Stack.Toolbar.MenuAction>
				{installed.includes(kit.id) ? (
					<Stack.Toolbar.MenuAction
						destructive
						icon="minus.circle"
						onPress={remove}
					>
						Remove from my kits
					</Stack.Toolbar.MenuAction>
				) : null}
				<Stack.Toolbar.MenuAction
					destructive
					icon="flag"
					onPress={() => reportKit(kit, gone)}
				>
					Report this kit
				</Stack.Toolbar.MenuAction>
				{kit.maker.kind === "user" ? (
					<Stack.Toolbar.MenuAction
						destructive
						icon="hand.raised"
						onPress={() => confirmBlock(kit, gone)}
					>
						{`Block ${kit.maker.name}`}
					</Stack.Toolbar.MenuAction>
				) : null}
			</Stack.Toolbar.Menu>
		</Stack.Toolbar>
	);
}
