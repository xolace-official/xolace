import { useEffect, useState } from "react";
import { ScopedTheme } from "uniwind";
import { NIGHT_VARIANT, type ThemeMode, themeVariant } from "@/design/themes";
import { followUpPill } from "@/dev/follow-up-pill";
import { type Today, TodayProvider } from "../today-data";
import { type CardMode, headerCopy, type TodayPhase } from "../today-model";
import { TodayScreen } from "../today-screen";
import { useFixtureCovers } from "./covers";
import { FIXTURE_ACTIONS } from "./fixture-actions";
import { type FixtureKindling, useFixtureKindling } from "./fixture-kindling";
import { FIXTURE_XOLACERS } from "./fixture-xolacers";
import {
	FIXTURE_CAMPFIRE,
	FIXTURE_DAY,
	FIXTURE_HOUR,
	FIXTURE_KEPT,
	FIXTURE_LONG_WORD,
	FIXTURE_MONTH_PROMPT,
	FIXTURE_NAME,
	FIXTURE_STREAK,
	FIXTURE_WEEKDAY,
	type FixtureModules,
	lowerModules,
	reflectState,
} from "./fixtures";

const WORD_AFTER_MS = 1200;
const IGNITE_AFTER_MS = 600;
const CYCLE_MS = 4000;
const PHASES: readonly TodayPhase[] = ["dawn", "day", "evening", "late"];

function usePhase(start: TodayPhase, cycle: boolean): TodayPhase {
	const [index, setIndex] = useState(() => PHASES.indexOf(start));
	// biome-ignore lint/plugin/no-unreasoned-effect: a dev-state timer that cycles the day's phases.
	useEffect(() => {
		if (!cycle) {
			return;
		}
		const id = setInterval(
			() => setIndex((i) => (i + 1) % PHASES.length),
			CYCLE_MS
		);
		return () => clearInterval(id);
	}, [cycle]);
	return PHASES[index] ?? start;
}

export type FixtureProps = FixtureKindling & {
	phase: TodayPhase;
	theme?: ThemeMode;
	/** Late keeps `theme` instead of the night theme (a theme picked after night mode began). */
	themeKept?: boolean;
	intro?: boolean;
	offline?: boolean;
	/** Today's data hasn't arrived (`ready` false): the modules draw their placeholders. */
	loading?: boolean;
	ignite?: boolean;
	rekindle?: boolean;
	cycle?: boolean;
	monthPrompt?: boolean;
	draft?: boolean;
	/** The question they kept: waiting, or with an older follow-up waiting above it. */
	kept?: "alone" | "with-follow-up" | "with-reminder";
	reflect?: CardMode;
	campfire?: keyof typeof FIXTURE_CAMPFIRE | "none";
	free?: boolean;
	lateWord?: boolean;
	/** A free user's kindling carries the quiet Xolace+ line. */
	plusLine?: boolean;
	longWord?: boolean;
	finding?: boolean;
	modules?: FixtureModules;
	xolacers?: keyof typeof FIXTURE_XOLACERS;
};

export function FixtureToday({
	phase: start,
	theme = "light",
	themeKept = false,
	intro = false,
	offline = false,
	loading = false,
	ignite = false,
	cycle = false,
	monthPrompt = false,
	draft = false,
	kept,
	reflect = "idle",
	campfire = "count",
	modules = "board",
	finding = false,
	lateWord = false,
	longWord = false,
	free = false,
	plusLine = false,
	rekindle = false,
	xolacers = "here",
	...kindlingProps
}: FixtureProps) {
	// Nothing about the person has loaded: offline drops it the same way.
	const noData = offline || loading;
	const covers = useFixtureCovers();
	const [wordIn, setWordIn] = useState(!lateWord);
	// biome-ignore lint/plugin/no-unreasoned-effect: a dev-state timer that brings the word in.
	useEffect(() => {
		if (wordIn) {
			return;
		}
		const id = setTimeout(() => setWordIn(true), WORD_AFTER_MS);
		return () => clearTimeout(id);
	}, [wordIn]);
	const phase = usePhase(start, cycle);
	const [grown, setGrown] = useState(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: a dev-state timer that grows the ignited streak.
	useEffect(() => {
		if (!ignite) {
			return;
		}
		const id = setTimeout(() => setGrown(true), IGNITE_AFTER_MS);
		return () => clearTimeout(id);
	}, [ignite]);

	const { eyebrow, greeting } = headerCopy(
		phase,
		FIXTURE_HOUR[phase],
		FIXTURE_WEEKDAY,
		noData ? null : FIXTURE_NAME
	);
	const [letGo, setLetGo] = useState(false);
	const [reminding, setReminding] = useState(true);
	const kindling = useFixtureKindling(kindlingProps);
	const state: Today["state"] = {
		campfire: campfire === "none" ? null : FIXTURE_CAMPFIRE[campfire],
		card: {
			draftWaiting: draft,
			mode: loading ? "loading" : reflect,
			monthPrompt: monthPrompt ? FIXTURE_MONTH_PROMPT : null,
			reflect: reflectState(reflect, phase, theme),
		},
		day: FIXTURE_DAY,
		eyebrow,
		findingDue: finding,
		greeting,
		intro,
		kept:
			kept && !letGo
				? {
						reminder: kept === "with-reminder" && reminding,
						text: FIXTURE_KEPT,
					}
				: null,
		...kindling,
		kindlingPlusLine: plusLine,
		...lowerModules(noData ? "loading" : modules, covers),
		...(longWord && !noData && modules === "board"
			? { word: FIXTURE_LONG_WORD }
			: {}),
		...(wordIn ? {} : { word: undefined }),
		listenLocked: free,
		phase,
		ready: !loading,
		rekindle:
			rekindle && !noData ? { busy: false, streak: FIXTURE_STREAK } : null,
		streak: noData
			? null
			: {
					count: rekindle ? 0 : FIXTURE_STREAK + (grown ? 1 : 0),
					igniteKey: grown ? 1 : 0,
				},
		xolacers: noData ? null : FIXTURE_XOLACERS[xolacers],
	};
	return (
		<ScopedTheme
			theme={
				phase === "late" && !themeKept
					? NIGHT_VARIANT
					: themeVariant("default", theme)
			}
		>
			<TodayProvider
				value={{
					actions: {
						...FIXTURE_ACTIONS,
						letGoKept: () => setLetGo(true),
						turnOffReminder: () => setReminding(false),
					},
					state,
				}}
			>
				<TodayScreen
					pill={kept === "with-follow-up" ? followUpPill : undefined}
				/>
			</TodayProvider>
		</ScopedTheme>
	);
}

export const today = (props: FixtureProps) => ({
	options: { headerShown: false },
	Screen: () => <FixtureToday {...props} />,
});
