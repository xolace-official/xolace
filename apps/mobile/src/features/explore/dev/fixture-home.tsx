import { Stack } from "expo-router";
import { useState } from "react";
import { KitCard } from "@/components/support-kit/kit-card";
import {
	CONT,
	FEATURED,
	FOR_YOU,
	FRESH,
	HOUR,
	KITS,
	SHORT,
} from "@/features/explore/dev/home-fixtures";
import {
	type HomeActions,
	HomeProvider,
	type HomeState,
} from "@/features/explore/home/home-data";
import { HomeScreen } from "@/features/explore/home/home-screen";
import type { DayPhase } from "@/lib/day-phase";

interface Options {
	fresh?: boolean;
	hearing?: string;
	loading?: boolean;
	locked?: boolean;
	noSessions?: boolean;
	phase?: DayPhase;
	playing?: string;
	startPicked?: boolean;
}

export function FixtureHome({
	phase = "day",
	locked = false,
	fresh = false,
	noSessions = false,
	loading = false,
	playing,
	startPicked,
	hearing,
}: Options) {
	const [cont, setCont] = useState(fresh ? [] : [...CONT]);
	const [named, setNamed] = useState(!(fresh || noSessions));
	const [now, setNow] = useState<string | null>(playing ?? null);
	const [isPlaying, setIsPlaying] = useState(playing !== undefined);
	const [heard, setHeard] = useState<string | null>(hearing ?? null);
	const play = (slug: string) => {
		if (locked) {
			return;
		}
		if (slug === now) {
			setIsPlaying((p) => !p);
			return;
		}
		setNow(slug);
		setIsPlaying(true);
	};
	let forYou: HomeState["forYou"];
	if (loading) {
		forYou = undefined;
	} else if (named) {
		forYou = FOR_YOU;
	} else {
		forYou = null;
	}
	const state: HomeState = {
		canPreview: hearing !== undefined,
		cont: loading ? undefined : cont,
		featured: loading ? undefined : FEATURED,
		forYou,
		fresh: loading ? undefined : FRESH,
		hearing: heard,
		hour: loading ? undefined : HOUR[phase],
		kits: loading ? undefined : KITS,
		locked,
		nowPlaying: now,
		phase,
		playing: isPlaying,
		short: loading ? undefined : SHORT,
		startPicked,
	};
	const actions: HomeActions = {
		door: () => undefined,
		hearEnd: (key) => setHeard((h) => (h === key ? null : h)),
		hearStart: setHeard,
		open: () => undefined,
		playHere: (t) => play(t.slug),
		removeContinue: (c) => setCont((all) => all.filter((x) => x.id !== c.id)),
		resume: () => undefined,
		seeAllKits: () => undefined,
		stopUsingSessions: () => setNamed(false),
	};
	return (
		<HomeProvider value={{ actions, state }}>
			<Stack.SearchBar
				hideWhenScrolling={false}
				placeholder="Search audio, music and Lantern"
			/>
			<HomeScreen KitCard={KitCard} />
		</HomeProvider>
	);
}
