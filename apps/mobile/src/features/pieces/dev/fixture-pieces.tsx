import { type ReactNode, useState } from "react";
import type { Reach } from "@/lib/connection/connection-model";
import { type Pieces, PiecesProvider } from "../pieces-data";
import type { Quote } from "../pieces-model";
import {
	makeAgain,
	NO_WORDS,
	type PlanSections,
	reuseWords,
	toggleLyrics,
	type Words,
} from "../words-model";

const ignore = () => undefined;

/**
 * A pieces screen on fixtures: nothing reaches the backend and nothing
 * plays. The composer's words still type, a failed or refused card's ✕
 * and words act on the fixture (#998, #999), a ready card's ⋯ menu renames,
 * deletes (no asking) and makes again on it (#1007), and "Not right now"
 * closes the care sheet. Draft for me, or a pick from its menu, drafts
 * nothing.
 */
export function FixturePieces({
	pieces,
	total = 1200,
	notice = null,
	quoted = null,
	care: careAtFirst = false,
	words: wordsAtFirst = "",
	lyrics,
	sections = null,
	drafting = false,
	draftingLyrics = false,
	paused = false,
	reach = "reachable",
	children,
}: {
	pieces: Pieces["state"]["pieces"];
	total?: number;
	notice?: string | null;
	quoted?: Quote | null;
	care?: boolean;
	words?: string;
	/** Lyrics on, holding these (#1000). */
	lyrics?: string;
	/** A plan the Sections sheet kept (#1001). */
	sections?: PlanSections | null;
	/** Draft for me on its way (#1000). */
	drafting?: boolean;
	/** What's on its way is lyrics. */
	draftingLyrics?: boolean;
	paused?: boolean;
	/** Offline or Xolace out of reach (#1009). */
	reach?: Reach;
	children: ReactNode;
}) {
	const [shown, setShown] = useState(pieces);
	const [care, setCare] = useState(careAtFirst);
	const [words, setWords] = useState<Words>(() => {
		const typed = { ...NO_WORDS, description: wordsAtFirst, sections };
		return lyrics === undefined
			? typed
			: { ...toggleLyrics(typed, true, false), lyrics };
	});
	const dismiss = (id: string) =>
		setShown((all) => all?.filter((p) => p._id !== id));
	const actions: Pieces["actions"] = {
		clearNotice: ignore,
		closeCare: () => setCare(false),
		dismiss,
		draft: () => Promise.resolve(),
		listened: ignore,
		loadMore: ignore,
		make: () => Promise.resolve(false),
		makeAgain: (piece) => setWords(makeAgain(NO_WORDS, piece).words),
		openComposer: ignore,
		openCredits: ignore,
		openSections: ignore,
		pickShorter: (lengthS) => setWords((w) => ({ ...w, lengthS })),
		playable: () => Promise.resolve(null),
		remove: dismiss,
		rename: (pieceId, title) =>
			setShown((all) =>
				all?.map((p) => (p._id === pieceId ? { ...p, title } : p))
			),
		reuse: (pieceId, next) => {
			setWords(reuseWords(NO_WORDS, next).words);
			dismiss(pieceId);
		},
		setWords: (next) => setWords((w) => ({ ...w, ...next })),
		toggleLyrics: (on) => setWords((w) => toggleLyrics(w, on, false)),
	};
	return (
		<PiecesProvider
			value={{
				actions,
				state: {
					canLoadMore: false,
					care,
					drafting,
					draftingLyrics,
					loadingMore: false,
					notice,
					paused,
					pieces: shown,
					quoted,
					reach,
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
