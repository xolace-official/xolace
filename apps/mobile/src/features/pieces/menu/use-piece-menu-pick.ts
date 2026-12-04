import { useState } from "react";
import type { Piece } from "../pieces-data";
import { usePiecesScreen } from "../pieces-data";
import type { PieceMenuItem } from "./menu-items";

/** A menu item's tap, and whether the rename dialog is up. */
export function usePieceMenuPick(piece: Piece) {
	const { actions } = usePiecesScreen();
	const [renaming, setRenaming] = useState(false);
	const pick = (key: PieceMenuItem["key"]) => {
		switch (key) {
			case "rename":
				setRenaming(true);
				break;
			case "makeAgain":
				actions.makeAgain(piece);
				break;
			case "delete":
				actions.remove(piece._id);
				break;
			default:
				break;
		}
	};
	return { closeRename: () => setRenaming(false), pick, renaming };
}
