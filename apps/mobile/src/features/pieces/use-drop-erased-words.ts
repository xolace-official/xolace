import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useEffect } from "react";
import { useReach } from "@/lib/connection/use-connection";
import { useServerClock } from "./use-server-clock";
import { useKeptWords } from "./words-store";

/**
 * Drops the composer's kept words once the server says a data wipe or
 * account deletion began after they were saved (#1008), from this device
 * or another. Asks only while there are words to drop. The words' time is
 * the phone's and the erasing's is Xolace's: words saved with the offset
 * between the two clocks are compared at once, and only words saved
 * without one wait for it, asked for only once there's an erasing to place.
 */
export function useDropErasedWords() {
	const { dropIfErased, hasWords, placed } = useKeptWords();
	const erasedAt = useQuery(
		api.pieces.erasure.erasedAt,
		hasWords ? {} : "skip"
	);
	const erased = erasedAt ?? null;
	const offset = useServerClock(useReach(), erased !== null && !placed);
	// biome-ignore lint/plugin/no-unreasoned-effect: drops the kept words (device storage) the maker erased.
	useEffect(() => {
		if (erased !== null) {
			dropIfErased(erased, offset);
		}
	}, [erased, offset, dropIfErased]);
}
