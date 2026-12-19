import { useEffect, useState } from "react";
import { announce } from "@/lib/announce";
import { LETTERS, UNDO_SECONDS } from "../copy";
import { readerAcknowledged, readerHidden, type Undo } from "../letters-model";
import { leaveReader } from "../letters-routes";
import type { LetterReader } from "./read-data";
import { createUndoTimer } from "./undo-timer";

const UNDO_MS = UNDO_SECONDS * 1000;

export function useReaderUndo({ state, actions }: LetterReader) {
	const [undo, setUndo] = useState<Undo | null>(state.opens.undo);
	const [acknowledgedHere, setAcknowledgedHere] = useState(false);
	const [timer] = useState(() => createUndoTimer(UNDO_MS, setUndo));
	// biome-ignore lint/plugin/no-unreasoned-effect: settles a pending undo with the server when the reader unmounts.
	useEffect(() => () => timer.leave(), [timer]);

	const begin = (kind: Undo, commit: () => void, after: () => void) => {
		const began = timer.begin(kind, { after, commit, hold: kind === "hide" });
		if (began) {
			const what =
				kind === "ack"
					? LETTERS.read.undoAcknowledged
					: LETTERS.read.undoHidden;
			announce(LETTERS.read.undoAvailable(what));
		}
	};

	const { letter } = state;
	const acknowledged = readerAcknowledged(letter, acknowledgedHere, undo);
	return {
		acknowledge: () => {
			if (!(acknowledged || undo)) {
				begin(
					"ack",
					() => {
						setAcknowledgedHere(true);
						actions.acknowledge();
					},
					() => announce(LETTERS.read.acknowledged)
				);
			}
		},
		acknowledged,
		hidden: readerHidden(letter, undo),
		hide: () => {
			if (!undo) {
				begin("hide", actions.hide, leaveReader);
			}
		},
		undo,
		undoIt: timer.cancel,
		unhide: () => {
			actions.unhide();
			announce(LETTERS.read.unhidden);
		},
	};
}
