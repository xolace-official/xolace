import { PIECE_TITLE_MAX_CHARS } from "@xolace/backend/shared";
import { useState } from "react";
import { NameDialog } from "@/components/settings-kit/name-dialog";
import { visibleLength } from "@/components/settings-kit/settings-layout";
import { PIECES_COPY as C } from "../copy";
import type { Piece } from "../pieces-data";
import { usePiecesScreen } from "../pieces-data";

/**
 * Rename (#1007): the title the maker sees, up to 60 characters as they
 * count them (an emoji is one), with no safety check. Starts from the
 * title shown now.
 */
export function RenameDialog({
	piece,
	open,
	onClose,
}: {
	piece: Piece;
	open: boolean;
	onClose: () => void;
}) {
	const { actions } = usePiecesScreen();
	const [draft, setDraft] = useState(piece.title ?? "");
	const tooLong = visibleLength(draft.trim()) > PIECE_TITLE_MAX_CHARS;
	return (
		<NameDialog
			autoCapitalize="words"
			canSave={draft.trim() !== ""}
			copy={C.rename}
			draft={draft}
			error={tooLong ? C.rename.tooLong(PIECE_TITLE_MAX_CHARS) : ""}
			max={PIECE_TITLE_MAX_CHARS}
			onCancel={onClose}
			onDraft={setDraft}
			onSave={(title) => {
				actions.rename(piece._id, title);
				onClose();
			}}
			open={open}
		/>
	);
}
