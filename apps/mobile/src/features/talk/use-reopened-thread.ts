import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useConvex } from "convex/react";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import type { ThreadLine } from "./use-thread";

export interface Reopen {
	sessionId: Id<"sessions">;
	thread: ThreadLine[];
}

export function useReopenedThread(): Reopen | "loading" | undefined {
	const { reopen } = useLocalSearchParams<{ reopen?: string }>();
	const sessionId = reopen as Id<"sessions"> | undefined;
	const convex = useConvex();
	// Each read keeps the session it's for, so a reopen of another session never
	// shows the last one's lines, nor a late answer for it.
	const [read, setRead] = useState<{
		sessionId: Id<"sessions">;
		thread: ThreadLine[] | Error;
	} | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: reads the talk's thread from the server (Convex) once there's a session.
	useEffect(() => {
		if (!sessionId) {
			return;
		}
		let cancelled = false;
		const keep = (lines: ThreadLine[] | Error) => {
			if (!cancelled) {
				setRead({ sessionId, thread: lines });
			}
		};
		convex.query(api.talk.turns.thread, { sessionId }).then(keep, keep);
		return () => {
			cancelled = true;
		};
	}, [convex, sessionId]);
	if (!sessionId) {
		return;
	}
	const thread = read?.sessionId === sessionId ? read.thread : undefined;
	if (thread instanceof Error) {
		throw thread;
	}
	return thread ? { sessionId, thread } : "loading";
}
