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
 * the phone's and the erasing's is Xolace's, so it waits for the offset
 * between the two clocks, asked for only once there's an erasing to place.
 */
export function useDropErasedWords() {
	const { dropIfErased, hasWords } = useKeptWords();
	const erasedAt = useQuery(
		api.pieces.erasure.erasedAt,
		hasWords ? {} : "skip"
	);
	const erased = erasedAt ?? null;
	const offset = useServerClock(useReach(), erased !== null);
	useEffect(() => {
		if (erased !== null && offset !== null) {
			dropIfErased(erased, offset);
		}
	}, [erased, offset, dropIfErased]);
}
