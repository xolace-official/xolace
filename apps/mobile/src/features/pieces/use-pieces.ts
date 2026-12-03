import { api } from "@xolace/backend/api";
import { useConvex, useMutation, useQuery } from "convex/react";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useState } from "react";
import { useCredits } from "@/lib/credits/use-credits";
import { playSoftPress } from "@/lib/haptics";
import { PIECES_COPY as C } from "./copy";
import type { Pieces } from "./pieces-data";
import { notice, priceToSend, type Quote } from "./pieces-model";

/**
 * A maker's pieces (#997): the list, the balance, generate and a ready
 * piece's signed link. Only `pieces.*` and the credit balance.
 */
export function usePieces(): Pieces {
	const convex = useConvex();
	const pieces = useQuery(api.pieces.pieces.mine, {});
	const credits = useCredits();
	const generate = useMutation(api.pieces.make.generate);
	const [sending, setSending] = useState(false);
	const [line, setLine] = useState<string | null>(null);
	const [quoted, setQuoted] = useState<Quote | null>(null);

	const make = async (description: string, lengthS: number) => {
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
			return said === null;
		} catch (e) {
			console.error("[pieces] generate failed:", e);
			setLine(C.tryAgain);
			return false;
		} finally {
			setSending(false);
		}
	};

	return {
		actions: {
			clearNotice: () => setLine(null),
			make,
			openComposer: () => {
				playSoftPress();
				router.push("/pieces/compose");
			},
			openCredits: () => router.push("/settings/plus-credits"),
			playable: (pieceId) =>
				convex.query(api.pieces.pieces.playable, { pieceId }),
		},
		state: { notice: line, pieces, quoted, sending, total: credits?.total },
	};
}
