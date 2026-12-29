import { api } from "@xolace/backend/api";
import { isSpecialty } from "@xolace/backend/convex/lib/specialties";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { isOn, offOf } from "../chat-model";
import { useServerNow } from "../use-server-now";
import { emailSupport } from "../use-support";
import type { RosterScreenData } from "./roster-data";
import { hereNow, rosterOf } from "./roster-model";
import { type Kept, keptIn, useSheet } from "./use-sheet";

export interface RosterRoute extends Kept {
	/** The tag to open on. */
	specialty?: string;
}

/** The Xolacers they could ask for a chat. */
export function useRoster({
	specialty,
	...kept
}: RosterRoute): RosterScreenData {
	const router = useRouter();
	const sheet = useSheet();
	const status = useQuery(api.chat.reads.status, {});
	const off = offOf(status);
	const minute = useQueryNow(MINUTE_MS);
	const now = useServerNow(MINUTE_MS);
	const directory = useStableQuery(
		api.xolacers.roster.directory,
		isOn(status) ? { now: minute } : "skip"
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
			emailSupport,
			open: (profileId) => {
				if (sheet.inFront()) {
					router.push({
						params: { profileId, ...keptIn(kept) },
						pathname: "/xolacers/[profileId]",
					});
				}
			},
			openHelp: sheet.openHelp,
			take: (way) => sheet.take(way, kept),
		},
		state:
			off || !directory
				? (off ?? { phase: "loading" })
				: {
						connecting,
						phase: "ready",
						...rosterOf({
							directory,
							filter,
							now,
							offline: connecting,
							wereHere: wereHere ?? hereNow(directory),
							writing: kept.writing !== undefined,
						}),
					},
	};
}
