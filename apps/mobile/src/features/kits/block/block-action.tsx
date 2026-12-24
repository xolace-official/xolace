import Block from "@expo/material-symbols/block.xml";
import Undo from "@expo/material-symbols/undo.xml";
import { Stack } from "expo-router";
import type { KitPageScreenData } from "../kit-page-data";
import { confirmed } from "../top/confirmed";
import type { MakerBlock } from "./block-model";
import { KIT_BLOCK } from "./copy";

const ICONS =
	process.env.EXPO_OS === "ios"
		? ({ block: "hand.raised", unblock: "hand.raised.slash" } as const)
		: { block: Block, unblock: Undo };

/**
 * "Block ‹name›" on a person's kit, after its confirm, or "Unblock ‹name›" on a
 * copy of one (#1253); null on any other kit. Called, not rendered: the native menu reads its actions
 * as direct children.
 */
export function blockAction(
	maker: MakerBlock | undefined,
	{ blockMaker, unblockMaker }: KitPageScreenData["actions"]
) {
	if (!maker) {
		return null;
	}
	return maker.blocked ? (
		<Stack.Toolbar.MenuAction icon={ICONS.unblock} onPress={unblockMaker}>
			{KIT_BLOCK.menu.unblock(maker.name)}
		</Stack.Toolbar.MenuAction>
	) : (
		<Stack.Toolbar.MenuAction
			destructive
			icon={ICONS.block}
			onPress={() => confirmed(KIT_BLOCK.ask(maker.name), blockMaker)}
		>
			{KIT_BLOCK.menu.block(maker.name)}
		</Stack.Toolbar.MenuAction>
	);
}
