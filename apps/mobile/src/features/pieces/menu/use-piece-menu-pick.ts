import { useState } from "react";
import type { Piece } from "../pieces-data";
import { usePiecesScreen } from "../pieces-data";
import type { PieceMenuItem } from "./menu-items";

/** A menu item's tap, and whether the rename dialog is up. */
export function usePieceMenuPick(piece: Piece) {
	const { actions } = usePiecesScreen();
	const [renaming, setRenaming] = useState(false);
	const pick = (key: PieceMenuItem["key"]) => {
		if (key === "rename") {
			setRenaming(true);
		} else if (key === "makeAgain") {
			actions.makeAgain(piece);
		} else {
			actions.remove(piece._id);
		}
	};
	return { closeRename: () => setRenaming(false), pick, renaming };
}
