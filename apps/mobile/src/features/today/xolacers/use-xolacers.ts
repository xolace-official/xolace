import { api } from "@xolace/backend/api";
import { useConvex, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { CHAT_V1 } from "@/lib/chat-v1";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { HOUR_MS, MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import {
	type Directory,
	mayAsk,
	type XolacersView,
	xolacersView,
} from "./xolacers-model";

const FRESH_MS = 5 * MINUTE_MS;

/**
 * The Xolacers they could ask. Read now and then, not watched: the roster reads every Xolacer, and
 * would run again for everyone on Today each time somebody came or went.
 */
export function useXolacers(wanted: boolean): {
	settled: boolean;
	xolacers: XolacersView | null;
} {
	const convex = useConvex();
	const asks = CHAT_V1 && wanted;
	const chat = useQuery(api.chat.reads.status, asks ? {} : "skip");
	const hour = useQueryNow(HOUR_MS);
	const age = useStableQuery(
		api.age.declarations.status,
		asks ? { now: hour } : "skip"
	)?.status;
	const reachable = !useCantReachXolace();
	const now = useQueryNow(FRESH_MS);
	const may = asks ? mayAsk(chat, age) : false;
	/** Null when it couldn't be read. */
	const [read, setRead] = useState<Directory | null>();
	// biome-ignore lint/plugin/no-unreasoned-effect: reads the roster from the server (Convex) every few minutes.
	useEffect(() => {
		if (!may) {
			return;
		}
		let cancelled = false;
		convex
			.query(api.xolacers.roster.directory, { now })
			.then((directory) => {
				if (!cancelled) {
					setRead(directory);
				}
			})
			.catch(() => {
				if (!cancelled) {
					setRead((last) => last ?? null);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [convex, may, now]);
	return {
		settled: may === false || (may === true && read !== undefined),
		xolacers: may && read ? xolacersView(read, reachable) : null,
	};
}
