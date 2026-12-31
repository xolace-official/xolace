import { api } from "@xolace/backend/api";
import { INTAKE_V2_VERSION } from "@xolace/backend/convex/lib/validators";
import { useConvex, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useFullContext } from "@/lib/convex/use-full-context";
import { useKindlingWeek } from "@/lib/convex/use-kindling-week";
import {
	HOUR_MS,
	useQueryNow,
	useQueryUtcDay,
} from "@/lib/convex/use-query-now";
import {
	useStablePaginatedQuery,
	useStableQuery,
} from "@/lib/convex/use-stable-query";
import {
	useNowPlaying,
	useNowPlayingIsPlaying,
} from "@/lib/now-playing/now-playing-store";
import { campfireView } from "./campfire/campfire-model";
import { heldEmptyMode, kindlingEmptyMode } from "./kindling/card-mode";
import { kindlingView } from "./kindling/kindling-model";
import { useKeptKindling } from "./kindling/use-kept-kindling";
import { usePlusLine } from "./kindling/use-plus-line";
import { momentView } from "./moments/moments-model";
import { railTiles } from "./rail/rail-model";
import { campfireSettled } from "./today-model";
import { wordLine } from "./word/word-model";

type CampfireStats = FunctionReturnType<typeof api.intake.campfireStats>;

function useCampfireStatsOnce(wanted: boolean): {
	stats: CampfireStats | null;
	settled: boolean;
} {
	const convex = useConvex();
	const [read, setRead] = useState<{
		stats: CampfireStats | null;
		settled: boolean;
	}>({ settled: false, stats: null });
	// biome-ignore lint/plugin/no-unreasoned-effect: reads the campfire stats from the server (Convex) once wanted.
	useEffect(() => {
		if (!wanted) {
			return;
		}
		let cancelled = false;
		convex
			.query(api.intake.campfireStats, {})
			.then((stats) => {
				if (!cancelled) {
					setRead({ settled: true, stats });
				}
			})
			.catch(() => {
				if (!cancelled) {
					setRead({ settled: true, stats: null });
				}
			});
		return () => {
			cancelled = true;
		};
	}, [convex, wanted]);
	return read;
}

/** The kindling Today can show, for `paths.getActive`. */
export const KINDLING_KINDS = {
	withFree: true,
	withRead: true,
	withTry: true,
} as const;

export function useModules() {
	const now = useQueryNow(HOUR_MS);
	const active = useStableQuery(api.paths.getActive, {
		now,
		...KINDLING_KINDS,
	});
	const { status } = usePlusEntitlement();
	const plusLine = usePlusLine(active, status);
	const settingUp = useQuery(api.paths.settingUp.get, { withFree: true });
	const { week } = useKindlingWeek(status === "free");
	const empty = kindlingEmptyMode({
		plus: status,
		settingUp,
		week,
	});
	const [lastEmpty, setLastEmpty] = useState(empty);
	if (empty !== undefined && empty !== lastEmpty) {
		setLastEmpty(empty);
	}
	const cohort = useStableQuery(api.cohort.getWeeklyCohortCard, { now });
	const context = useFullContext();
	const v2Intake = context?.intake?.intakeVersion === INTAKE_V2_VERSION;
	const { stats, settled } = useCampfireStatsOnce(
		cohort?.status === "hidden" && v2Intake
	);
	const kindling = useKeptKindling(
		active === undefined ? undefined : kindlingView(active)
	);
	return {
		campfire: campfireView(cohort, stats, v2Intake),
		campfireSettled: campfireSettled(
			cohort?.status,
			context === undefined ? undefined : v2Intake,
			settled
		),
		kindling,
		kindlingEmpty: heldEmptyMode(lastEmpty, empty),
		plusLine,
	};
}

const HOURS_IN_DAY = 24;
export const utcClock = () => {
	const hour = Math.floor(Date.now() / HOUR_MS);
	return { day: Math.floor(hour / HOURS_IN_DAY), hour };
};

function useUtcClock() {
	const [clock, setClock] = useState(utcClock);
	// biome-ignore lint/plugin/no-unreasoned-effect: re-reads the clock when the app comes back (AppState).
	useEffect(() => {
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "active") {
				setClock(utcClock());
			}
		});
		return () => sub.remove();
	}, []);
	return clock;
}

const MOMENT_COUNT = 4;

export function useLowerModules() {
	const shelf = useStableQuery(api.browse.hub.getNewShelf, useUtcClock());
	const nowPlaying = useNowPlaying();
	const isPlaying = useNowPlayingIsPlaying();
	const timeline = useStablePaginatedQuery(
		api.sessions.listForTimeline,
		{ now: useQueryUtcDay() },
		{ initialNumItems: MOMENT_COUNT }
	);
	const quote = useStableQuery(api.dailyQuotes.getToday, {
		now: useQueryNow(HOUR_MS),
	});
	const { status } = usePlusEntitlement();
	return {
		listenLocked: status === "free",
		moments:
			timeline.status === "LoadingFirstPage"
				? undefined
				: timeline.results.slice(0, MOMENT_COUNT).map(momentView),
		playingSlug: isPlaying ? (nowPlaying?.slug ?? null) : null,
		rail: shelf === undefined ? undefined : railTiles(shelf),
		word: wordLine(quote),
	};
}
