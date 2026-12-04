import { type ReactNode, useState } from "react";
import { type Pieces, PiecesProvider } from "../pieces-data";
import type { Quote } from "../pieces-model";
import { DEFAULT_LENGTH_S, type Words } from "../words-model";

const ignore = () => undefined;

/**
 * A pieces screen on fixtures: nothing reaches the backend and nothing
 * plays. The composer's words still type, a failed or refused card's ✕
 * and words act on the fixture (#998, #999), and "Not right now" closes
 * the care sheet.
 */
export function FixturePieces({
	pieces,
	total = 1200,
	notice = null,
	quoted = null,
	care: careAtFirst = false,
	words: wordsAtFirst = "",
	paused = false,
	children,
}: {
	pieces: Pieces["state"]["pieces"];
	total?: number;
	notice?: string | null;
	quoted?: Quote | null;
	care?: boolean;
	words?: string;
	paused?: boolean;
	children: ReactNode;
}) {
	const [shown, setShown] = useState(pieces);
	const [care, setCare] = useState(careAtFirst);
	const [words, setWords] = useState<Words>({
		description: wordsAtFirst,
		lengthS: DEFAULT_LENGTH_S,
	});
	const dismiss = (id: string) =>
		setShown((all) => all?.filter((p) => p._id !== id));
	const actions: Pieces["actions"] = {
		clearNotice: ignore,
		closeCare: () => setCare(false),
		dismiss,
		make: () => Promise.resolve(false),
		openComposer: ignore,
		openCredits: ignore,
		playable: () => Promise.resolve(null),
		reuse: (pieceId, next) => {
			setWords(next);
			dismiss(pieceId);
		},
		setWords: (next) => setWords((w) => ({ ...w, ...next })),
	};
	return (
		<PiecesProvider
			value={{
				actions,
				state: {
					care,
					notice,
					paused,
					pieces: shown,
					quoted,
					sending: false,
					total,
					words,
				},
			}}
		>
			{children}
		</PiecesProvider>
	);
}
