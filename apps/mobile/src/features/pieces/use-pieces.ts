import { api } from "@xolace/backend/api";
import { useConvex, useMutation, useQuery } from "convex/react";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { useCredits } from "@/lib/credits/use-credits";
import { playSoftPress } from "@/lib/haptics";
import { PIECES_COPY as C } from "./copy";
import type { Pieces } from "./pieces-data";
import {
	notice,
	priceToSend,
	type Quote,
	reuseWords,
	type Words,
} from "./pieces-model";

/** The length the composer starts at: 1 min for an instrumental (#995 story 18). */
const DEFAULT_LENGTH_S = 60;

/**
 * A maker's pieces (#997): the list, the balance, generate and a ready
 * piece's signed link. The composer (`thread`) also gets failed cards and
 * what clears them (#998). Only `pieces.*` and the credit balance.
 */
export function usePieces({ thread }: { thread: boolean }): Pieces {
	const convex = useConvex();
	const listed = useQuery(api.pieces.pieces.mine, thread ? "skip" : {});
	const threaded = useQuery(api.pieces.pieces.thread, thread ? {} : "skip");
	const credits = useCredits();
	const generate = useMutation(api.pieces.make.generate);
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
			const said = notice(result);
			setLine(said);
			if (said === null) {
				setWordsState((w) => ({ ...w, description: "" }));
			}
			return said === null;
		} catch (e) {
			console.error("[pieces] generate failed:", e);
			setLine(C.tryAgain);
			return false;
		} finally {
			setSending(false);
		}
	};

	const reuse: Pieces["actions"]["reuse"] = (piece) => {
		const { ask, words: next } = reuseWords(words, piece);
		const put = () => {
			setWords(next);
			dismiss(piece._id);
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
			dismiss,
			make,
			openComposer: () => {
				playSoftPress();
				router.push("/pieces/compose");
			},
			openCredits: () => router.push("/settings/plus-credits"),
			playable: (pieceId) =>
				convex.query(api.pieces.pieces.playable, { pieceId }),
			reuse,
			setWords,
		},
		state: {
			notice: line,
			pieces: thread ? threaded : listed,
			quoted,
			sending,
			total: credits?.total,
			words,
		},
	};
}
