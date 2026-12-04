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
import { notice, priceToSend, type Quote } from "./pieces-model";
import { DEFAULT_LENGTH_S, reuseWords, type Words } from "./words-model";

/**
 * A maker's pieces (#997): the list, the balance, generate and a ready
 * piece's signed link. The composer (`thread`) also gets failed (#998) and
 * refused (#999) cards and what clears them, the care sheet (#999) and
 * whether staff paused Make (#1003). Only `pieces.*` and the credit balance.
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
	const [words, setWordsState] = useState<Words>({
		description: "",
		lengthS: DEFAULT_LENGTH_S,
	});

	const setWords = (next: Partial<Words>) => {
		setWordsState((w) => ({ ...w, ...next }));
		setLine(null);
	};

	const dismiss: Pieces["actions"]["dismiss"] = (pieceId) => {
		clear({ pieceId }).catch((e: unknown) => {
			console.error("[pieces] dismiss failed:", e);
		});
	};

	const make = async () => {
		const { description, lengthS } = words;
		setSending(true);
		setLine(null);
		try {
			const result = await generate({
				description: description.trim(),
				lengthS,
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
				setWordsState((w) => ({ ...w, description: "" }));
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
			setWords(next);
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
		},
		state: {
			care,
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
