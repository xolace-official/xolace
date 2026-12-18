import type { Reach } from "@/lib/connection/connection-model";
import { PIECES_COPY as C } from "../copy";

/** What a ready piece's ⋯ menu offers (#1007), in order, on both platforms. */
export interface PieceMenuItem {
	destructive: boolean;
	key: "rename" | "makeAgain" | "delete";
	label: string;
	/** SF Symbol, shown in the iOS menu. */
	symbol: "pencil" | "arrow.clockwise" | "trash";
}

const PIECE_MENU: readonly PieceMenuItem[] = [
	{ destructive: false, key: "rename", label: C.menu.rename, symbol: "pencil" },
	{
		destructive: false,
		key: "makeAgain",
		label: C.menu.makeAgain,
		symbol: "arrow.clockwise",
	},
	{ destructive: true, key: "delete", label: C.menu.delete, symbol: "trash" },
];

/** A menu item as offered right now: off, and why, while it needs a connection. */
export type OfferedMenuItem = PieceMenuItem & { off: string | null };

/**
 * The menu as offered (#1009): Rename and Delete wait for a connection,
 * since Convex would queue them and apply them later; Make again only
 * fills the composer, so it stays on.
 */
export function pieceMenu(reach: Reach): readonly OfferedMenuItem[] {
	return PIECE_MENU.map((item) => ({
		...item,
		off:
			item.key !== "makeAgain" && reach !== "reachable"
				? C.offline.needsConnection
				: null,
	}));
}

/**
 * Where the menu sits: on a card (the theme's muted ink) or in the
 * full-screen player, whose glass is always dark.
 */
export type MenuTone = "card" | "player";
