import { PIECES_COPY as C } from "../copy";

/** What a ready piece's ⋯ menu offers (#1007), in order, on both platforms. */
export type PieceMenuItem = {
	key: "rename" | "makeAgain" | "delete";
	label: string;
	/** SF Symbol, shown in the iOS menu. */
	symbol: "pencil" | "arrow.clockwise" | "trash";
	destructive: boolean;
};

export const PIECE_MENU: readonly PieceMenuItem[] = [
	{ destructive: false, key: "rename", label: C.menu.rename, symbol: "pencil" },
	{
		destructive: false,
		key: "makeAgain",
		label: C.menu.makeAgain,
		symbol: "arrow.clockwise",
	},
	{ destructive: true, key: "delete", label: C.menu.delete, symbol: "trash" },
];

/**
 * Where the menu sits: on a card (the theme's muted ink) or in the
 * full-screen player, whose glass is always dark.
 */
export type MenuTone = "card" | "player";
