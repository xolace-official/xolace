import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useEffect } from "react";
import { useKeptWords } from "./words-store";

/**
 * Drops the composer's kept words once the server says a data wipe or
 * account deletion began after they were saved (#1008), from this device
 * or another. Asks only while there are words to drop.
 */
export function useDropErasedWords() {
	const { dropIfErased, hasWords } = useKeptWords();
	const erasedAt = useQuery(
		api.pieces.erasure.erasedAt,
		hasWords ? {} : "skip"
	);
	useEffect(() => {
		if (erasedAt !== undefined) {
			dropIfErased(erasedAt);
		}
	}, [erasedAt, dropIfErased]);
}
