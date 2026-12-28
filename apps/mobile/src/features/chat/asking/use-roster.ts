import { api } from "@xolace/backend/api";
import { isSpecialty } from "@xolace/backend/convex/lib/specialties";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useServerNow } from "../use-server-now";
import type { RosterScreenData } from "./roster-data";
import { hereNow, rosterOf } from "./roster-model";
import { useSheet } from "./use-sheet";

export interface RosterRoute {
	/** The tag to open on. */
	specialty?: string;
	/** The kindling twig that asking one of them completes. */
	stepId?: string;
}

/** The Xolacers they could ask for a chat. */
export function useRoster({
	specialty,
	stepId,
}: RosterRoute): RosterScreenData {
	const router = useRouter();
	const sheet = useSheet();
	const live = useQuery(api.chat.reads.status, {})?.live;
	const minute = useQueryNow(MINUTE_MS);
	const now = useServerNow(MINUTE_MS);
	const directory = useStableQuery(
		api.xolacers.roster.directory,
		live ? { now: minute } : "skip"
	);
	const connecting = useCantReachXolace();
	const [filter, setFilter] = useState<string | null>(
		isSpecialty(specialty) ? specialty : null
	);
	const [wereHere, setWereHere] = useState<ReadonlySet<string> | null>(null);
	if (directory && wereHere === null) {
		setWereHere(hereNow(directory));
	}
	return {
		actions: {
			choose: setFilter,
			close: sheet.close,
			open: (profileId) => {
				if (sheet.inFront()) {
					router.push({
						params: { profileId, ...(stepId ? { stepId } : {}) },
						pathname: "/xolacers/[profileId]",
					});
				}
			},
			openHelp: sheet.openHelp,
			seeChats: sheet.toChats,
		},
		state:
			live === false || !directory
				? { phase: live === false ? "holding" : "loading" }
				: {
						connecting,
						phase: "ready",
						...rosterOf({
							directory,
							filter,
							now,
							offline: connecting,
							wereHere: wereHere ?? hereNow(directory),
						}),
					},
	};
}
