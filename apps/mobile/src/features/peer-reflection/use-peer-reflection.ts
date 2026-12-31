import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { useSessionMode } from "@/context/session-mode-context";
import { HOUR_MS, queryNow } from "@/lib/convex/use-query-now";
import { goHome } from "@/lib/landing";
import { useSessionEndHref } from "@/lib/path-session/session-end-href";
import { usePathSession } from "@/lib/path-session/use-path-session";
import { COPY } from "./copy";
import { useGoneStore } from "./gone-store";
import type { PeerReflection } from "./peer-reflection-data";
import {
	bridgeShows,
	cardsOf,
	firstOf,
	flipped,
	liveCounts,
	type Ready,
	recount,
	resultsOf,
	wantsRecent,
} from "./peer-reflection-model";

const RECENT = { limit: 4 } as const;
const NO_IDS: Id<"reflections">[] = [];

export function usePeerReflectionData(): PeerReflection {
	const router = useRouter();
	const posthog = usePostHog();
	const { isNight } = useSessionMode();
	const { sessionId, session, isLoading, startPath, completePath } =
		usePathSession();
	const afterPath = useSessionEndHref(sessionId);
	const started = useRef<boolean>(false);
	const finishing = useRef<boolean>(false);
	const gone = useGoneStore((s) => s.gone);
	const leave = useGoneStore((s) => s.leave);
	const back = useGoneStore((s) => s.back);

	// biome-ignore lint/plugin/no-unreasoned-effect: starts the session's path on the server (Convex) once it's selected.
	useEffect(() => {
		if (started.current || !sessionId || !session) {
			return;
		}
		if (session.state === "path_selected") {
			startPath().then((ok) => {
				if (ok) {
					started.current = true;
				}
			});
		} else if (session.state === "path_in_progress") {
			started.current = true;
		}
	}, [sessionId, session, startPath]);

	// biome-ignore lint/plugin/no-unreasoned-effect: goes home (navigation) when there's no session to show.
	useEffect(() => {
		if (!(isLoading || sessionId || finishing.current)) {
			goHome();
		}
	}, [isLoading, sessionId]);

	// The peer line they tapped to get here, which the server checks again. The time holds
	// still, so what is on screen isn't asked for anew each hour.
	const { lineId } = useLocalSearchParams<{ lineId?: string }>();
	const [now] = useState(() => queryNow(HOUR_MS));
	const line = lineId ? { lineId, now } : {};
	const matched = useQuery(
		api.reflections.matchForSession,
		sessionId ? { ...line, sessionId } : "skip"
	);
	const [kept, setKept] = useState<Ready | null>(null);
	const recent = useQuery(
		api.reflections.listRecent,
		wantsRecent(kept, matched) ? RECENT : "skip"
	);
	let first = kept;
	if (first === null) {
		// With nothing matched, the line they tapped has gone: it isn't a recent one either.
		const others = recent?.filter((r) => r._id !== lineId);
		first = firstOf(resultsOf(matched, others), gone);
		if (first) {
			setKept(first);
		}
	}
	const shown = first && liveCounts(first, matched, recent);
	const rows = shown?.rows ?? [];
	const set = shown?.set ?? "match";
	const reflectionIds =
		rows.length > 0 ? rows.map((r) => r._id as Id<"reflections">) : NO_IDS;
	const resonated = useQuery(
		api.reflections.hasResonated,
		reflectionIds.length > 0 ? { reflectionIds } : "skip"
	);

	const hide = useMutation(api.reflections.hide.hide);
	const toggleResonance = useMutation(
		api.reflections.toggleResonance
	).withOptimisticUpdate((store, { reflectionId }) => {
		const mine = store.getQuery(api.reflections.hasResonated, {
			reflectionIds,
		});
		if (mine === undefined) {
			return;
		}
		const on = mine[reflectionId] !== true;
		store.setQuery(
			api.reflections.hasResonated,
			{ reflectionIds },
			flipped(mine, reflectionId)
		);
		if (sessionId) {
			const m = store.getQuery(api.reflections.matchForSession, {
				...line,
				sessionId,
			});
			if (m) {
				store.setQuery(
					api.reflections.matchForSession,
					{ ...line, sessionId },
					recount(m, reflectionId, on)
				);
			}
		}
		const r = store.getQuery(api.reflections.listRecent, RECENT);
		if (r) {
			store.setQuery(
				api.reflections.listRecent,
				RECENT,
				recount(r, reflectionId, on)
			);
		}
	});

	const toggle = async (id: string) => {
		const index = rows.findIndex((r) => r._id === id);
		try {
			const result = await toggleResonance({
				reflectionId: id as Id<"reflections">,
			});
			if (result.rateLimited) {
				toast(COPY.toast.slow, { variant: "warning" });
				return;
			}
			posthog.capture("peer_resonance_toggled", {
				is_fallback: set === "recent",
				reflection_index: index,
				resonated: result.resonated,
			});
		} catch {
			toast(COPY.toast.failed, { variant: "danger" });
		}
	};

	const done = async () => {
		if (finishing.current) {
			return;
		}
		finishing.current = true;
		const href = afterPath("peers");
		await completePath(true);
		router.replace(href);
	};

	return {
		actions: {
			done: () => {
				done();
			},
			hide: (id) => {
				leave(id, "hidden");
				toast(COPY.toast.hidden);
				hide({ reflectionId: id as Id<"reflections"> }).catch(() => {
					back(id);
					toast(COPY.toast.failed, { variant: "danger" });
				});
				posthog.capture("peer_reflection_hidden", {
					is_fallback: set === "recent",
					reflection_index: rows.findIndex((r) => r._id === id),
				});
			},
			report: (id) => {
				router.push({
					params: { reflectionId: id },
					pathname: "/report-reflection",
				});
			},
			toggle: (id) => {
				toggle(id);
			},
		},
		state: {
			bridge: bridgeShows(session?.distilledText),
			cards: cardsOf(rows, resonated, gone),
			late: isNight,
			set,
			status:
				isLoading ||
				shown === null ||
				(rows.length > 0 && resonated === undefined)
					? "loading"
					: "ready",
		},
	};
}
