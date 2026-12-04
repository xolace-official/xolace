import { api } from "@xolace/backend/api";
import { useAction, useConvex, useMutation, useQuery } from "convex/react";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useCredits } from "@/lib/credits/use-credits";
import { playSoftPress } from "@/lib/haptics";
import { PIECES_COPY as C } from "./copy";
import { useUtcMonthNow } from "./month-clock";
import type { Pieces } from "./pieces-data";
import { draftNotice, notice, priceToSend, type Quote } from "./pieces-model";
import {
	draftTarget,
	lyricsToSend,
	NO_WORDS,
	reuseWords,
	toggleLyrics,
	type Words,
} from "./words-model";

/**
 * A maker's pieces (#997): the list, the balance, generate and a ready
 * piece's signed link. The composer (`thread`) also gets failed (#998) and
 * refused (#999) cards and what clears them, the care sheet (#999),
 * whether staff paused Make (#1003), and the lyrics and Draft for me
 * (#1000). Only `pieces.*` and the credit balance.
 */
export function usePieces({ thread }: { thread: boolean }): Pieces {
	const convex = useConvex();
	const listed = useQuery(api.pieces.pieces.mine, thread ? "skip" : {});
	const threaded = useQuery(api.pieces.pieces.thread, thread ? {} : "skip");
	// One state, whatever paused it (#1003); the server re-checks on every tap.
	// Asked again when the UTC month turns, and kept while that answer loads.
	const now = useUtcMonthNow();
	const paused = useStableQuery(
		api.pieces.pause.isPaused,
		thread ? { now } : "skip"
	);
	const credits = useCredits();
	// An action: the words are checked before anything is held (#999).
	const generate = useAction(api.pieces.make.generate);
	// Free, and never a generate: nothing is held or stored (#1000).
	const draftDescription = useAction(api.pieces.draft.description);
	const draftLyrics = useAction(api.pieces.draft.lyrics);
	// The card goes at once, offline too: the mutation waits for the server.
	const clear = useMutation(api.pieces.pieces.dismiss).withOptimisticUpdate(
		(store, { pieceId }) => {
			const cards = store.getQuery(api.pieces.pieces.thread, {});
			if (cards) {
				store.setQuery(
					api.pieces.pieces.thread,
					{},
					cards.filter((p) => p._id !== pieceId)
				);
			}
		}
	);
	const [sending, setSending] = useState(false);
	const [line, setLine] = useState<string | null>(null);
	const [care, setCare] = useState(false);
	const [quoted, setQuoted] = useState<Quote | null>(null);
	const [words, setWordsState] = useState<Words>(NO_WORDS);
	// The maker picked a length: Lyrics no longer moves it (#1000).
	const [picked, setPicked] = useState(false);
	const [drafting, setDrafting] = useState(false);

	const setWords: Pieces["actions"]["setWords"] = (next) => {
		if (next.lengthS !== undefined) {
			setPicked(true);
		}
		setWordsState((w) => ({ ...w, ...next }));
		setLine(null);
	};

	const lyricsChip = (on: boolean) => {
		setWordsState((w) => toggleLyrics(w, on, picked));
		setLine(null);
	};

	const draft = async () => {
		const what = draftTarget(words);
		const description = words.description.trim();
		setDrafting(true);
		setLine(null);
		try {
			const result =
				what === "lyrics"
					? await draftLyrics({
							description,
							lengthS: words.lengthS,
							lyrics: lyricsToSend(words),
						})
					: await draftDescription({ description });
			if (result.outcome === "drafted") {
				setWordsState((w) => ({
					...w,
					...(what === "lyrics"
						? { lyrics: result.text }
						: { description: result.text }),
				}));
			}
			setLine(draftNotice(result));
			setCare(result.outcome === "crisis");
		} catch (e) {
			// The maker's words stay as they were.
			console.error("[pieces] draft failed:", e);
			setLine(draftNotice({ outcome: "kept" }));
		} finally {
			setDrafting(false);
		}
	};

	const dismiss: Pieces["actions"]["dismiss"] = (pieceId) => {
		clear({ pieceId }).catch((e: unknown) => {
			console.error("[pieces] dismiss failed:", e);
		});
	};

	const make = async () => {
		const { description, lengthS } = words;
		const lyrics = lyricsToSend(words);
		setSending(true);
		setLine(null);
		try {
			const result = await generate({
				description: description.trim(),
				lengthS,
				lyrics,
				price: priceToSend(lengthS, quoted),
				requestId: randomUUID(),
			});
			setQuoted(
				result.outcome === "priceChanged"
					? { lengthS, price: result.price }
					: null
			);
			setLine(notice(result));
			setCare(result.outcome === "crisis");
			// Every other outcome keeps the words (#999).
			const started = result.outcome === "started";
			if (started) {
				setWordsState((w) => ({ ...w, description: "", lyrics: "" }));
			}
			return started;
		} catch (e) {
			console.error("[pieces] generate failed:", e);
			setLine(C.tryAgain);
			return false;
		} finally {
			setSending(false);
		}
	};

	const reuse: Pieces["actions"]["reuse"] = (pieceId, card) => {
		const { ask, words: next } = reuseWords(words, card);
		const put = () => {
			// The card's length counts as picked: it's the one they chose.
			setPicked(true);
			setWordsState(next);
			setLine(null);
			dismiss(pieceId);
		};
		if (!ask) {
			put();
			return;
		}
		Alert.alert(C.replace.title, undefined, [
			{ style: "cancel", text: C.replace.keep },
			{ onPress: put, style: "destructive", text: C.replace.replace },
		]);
	};

	return {
		actions: {
			clearNotice: () => setLine(null),
			closeCare: () => setCare(false),
			dismiss,
			draft,
			make,
			openComposer: () => {
				playSoftPress();
				router.push("/pieces/compose");
			},
			// Talk's packs sheet, in credits, with Plus offered there (#1002).
			openCredits: () =>
				router.push({ params: { for: "piece" }, pathname: "/more-talk-time" }),
			playable: (pieceId) =>
				convex.query(api.pieces.pieces.playable, { pieceId }),
			reuse,
			setWords,
			toggleLyrics: lyricsChip,
		},
		state: {
			care,
			drafting,
			notice: line,
			paused,
			pieces: thread ? threaded : listed,
			quoted,
			sending,
			total: credits?.total,
			words,
		},
	};
}
