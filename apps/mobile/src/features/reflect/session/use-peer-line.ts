import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useQuery } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { useEffect, useState } from "react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { trackPeerLine } from "../analytics";
import type { ReflectStage } from "../reflect-model";

export interface PeerLine {
	id: Id<"reflections">;
	text: string;
}

/**
 * The line "You're not alone" shows in place of its own words (#1396). Asked while they
 * read the mirror and settled as the tiles are drawn, so none arrives under their finger:
 * one that hasn't answered by then isn't shown. One the server takes back goes.
 */
export function usePeerLine(
	sessionId: Id<"sessions"> | null,
	stage: ReflectStage
): PeerLine | null {
	const posthog = usePostHog();
	const now = useQueryNow(HOUR_MS);
	/** Settled as this session's tiles are drawn: undefined before them. */
	const [settled, setSettled] = useState<
		{ line: PeerLine | null; sessionId: Id<"sessions"> | null } | undefined
	>();
	const drawn = settled?.sessionId === sessionId ? settled.line : undefined;
	const asks = stage === "mirror" || (stage === "next" && drawn !== null);
	const answer = useQuery(
		api.reflections.line.get,
		sessionId && asks ? { lineId: drawn?.id, now, sessionId } : "skip"
	);
	if (stage === "next" && drawn === undefined) {
		setSettled({ line: answer ?? null, sessionId });
	} else if (stage === "next" && drawn && answer === null) {
		setSettled({ line: null, sessionId });
	} else if (stage !== "next" && stage !== "heard" && settled !== undefined) {
		setSettled(undefined);
	}

	const shown = stage === "next" && Boolean(drawn);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog that a line was on the card, once each time the tiles are drawn.
	useEffect(() => {
		if (shown) {
			trackPeerLine(posthog, "peer_line_shown");
		}
	}, [shown, posthog]);

	return drawn ?? null;
}
