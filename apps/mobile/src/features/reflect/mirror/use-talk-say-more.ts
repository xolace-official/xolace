import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useCredits } from "@/lib/credits/use-credits";
import { talkCredits, tooFewToTalk } from "@/lib/talk/talk-time";

/**
 * "Say more" on a talk's mirror reopens the talk, on the same credits rule
 * as starting one (#967). Out of credits, the mirror says so and offers the
 * "More talk time" sheet instead. Neither shows while credits load or a
 * talk's charge is still settling.
 */
export function useTalkSayMore(sessionId: Id<"sessions"> | null) {
	const posthog = usePostHog();
	const now = useQueryNow(HOUR_MS);
	const session = useQuery(
		api.sessions.getById,
		sessionId ? { now, sessionId } : "skip"
	);
	const isTalk = session?.entryType === "talk";
	const credits = talkCredits(useCredits(isTalk));
	if (!(isTalk && sessionId)) {
		return null;
	}
	const out = tooFewToTalk(credits);
	return {
		offered: credits !== undefined && !out,
		open: () => {
			posthog.capture("mirror_say_more", { entry_type: "talk", sessionId });
			router.push({ params: { reopen: sessionId }, pathname: "/talk" });
		},
		openMore: () => router.push("/more-talk-time"),
		out,
	};
}
