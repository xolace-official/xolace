import type { DevState } from "@/dev/dev-state";
import { pickSleep } from "@/lib/now-playing/sleep-timer";
import { fixture } from "./fixture-player";
import {
	AT,
	HEAVY,
	INSTRUMENTAL,
	MUSIC,
	NO_PEAKS,
	SPOKEN,
	SUNG,
} from "./fixtures";

const SPOKEN_AT = { at: AT.spoken, track: SPOKEN } as const;
const SLOW_SEEK = { at: 60, seekLatencyMs: 1500, track: NO_PEAKS } as const;
const TIMER = { ...pickSleep(30), left: 1680 };
const FADING = { ...pickSleep(30), left: 24 };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{ id: "playing", title: "03 Playing, spoken", ...fixture(SPOKEN_AT) },
	{
		id: "playing-still",
		title: "03 Playing, spoken (clock held)",
		...fixture({ ...SPOKEN_AT, still: true }),
	},
	{
		id: "paused",
		title: "04 Paused: the cover at .88",
		...fixture({ ...SPOKEN_AT, paused: true }),
	},
	{
		id: "music",
		title: "06 Music: the line, attribution",
		...fixture({ at: AT.music, still: true, track: MUSIC }),
	},
	{
		id: "music-repeat",
		title: "07 Music, Repeat on: the length",
		...fixture({ at: AT.music, repeat: true, still: true, track: MUSIC }),
	},
	{
		id: "slow-seek",
		title: "Scrub, the seek landing 1.5 s late",
		...fixture(SLOW_SEEK),
	},
	{
		id: "slow-seek-unguarded",
		title: "Scrub, 1.5 s late, without the guard (the bug)",
		...fixture({ ...SLOW_SEEK, unguarded: true }),
	},
	{
		id: "timer",
		title: "09 A timer running: 28 min",
		...fixture({ ...SPOKEN_AT, sleep: TIMER, still: true }),
	},
	{
		id: "timer-fading",
		title: "10 The last 30 s (counts down)",
		...fixture({ ...SPOKEN_AT, sleep: FADING }),
	},
	{
		id: "timer-end",
		title: "11 Timer: End of track",
		...fixture({ ...SPOKEN_AT, sleep: pickSleep("end"), still: true }),
	},
	{
		id: "timer-ended",
		title: "12 Paused by the sleep timer",
		...fixture({
			...SPOKEN_AT,
			paused: true,
			sleep: { ...pickSleep("off"), slept: true },
		}),
	},
	{
		id: "paused-offline",
		title: "13 Paused · you're offline",
		...fixture({ ...SPOKEN_AT, paused: true, pausedOffline: true }),
	},
	{
		id: "crisis-line",
		title: "14 A tier-4 track: the crisis line",
		...fixture({ at: AT.heavy, still: true, track: HEAVY }),
	},
	{
		id: "no-peaks",
		title: "15 Spoken, no peaks yet: the line",
		...fixture({ ...SPOKEN_AT, still: true, track: NO_PEAKS }),
	},
	{
		id: "cant-reach",
		title: "16 Couldn’t reach: Try again",
		...fixture({ ...SPOKEN_AT, status: "error" }),
	},
	{
		id: "repeat",
		title: "17 Repeat on, spoken",
		...fixture({ ...SPOKEN_AT, repeat: true, still: true }),
	},
	{
		id: "loading",
		title: "Loading the track",
		...fixture({ status: "loading" }),
	},
	{
		id: "gone",
		title: "This one isn’t here anymore",
		...fixture({ status: "gone" }),
	},
	{
		id: "piece-lyrics",
		title: "A piece, sung: the lyrics following (#1006)",
		...fixture({ at: AT.sung, piece: SUNG }),
	},
	{
		id: "piece-lyrics-paused",
		title: "A piece, sung, paused mid-line",
		...fixture({ at: AT.sung, paused: true, piece: SUNG }),
	},
	{
		id: "piece-lyrics-sleep",
		title: "A piece, sung, with the sleep timer beside the lyrics",
		...fixture({ at: AT.sung, piece: SUNG, sleep: pickSleep(15) }),
	},
	{
		id: "piece-instrumental",
		title: "A piece with no words: no lyrics, its sleep timer at the edge",
		...fixture({ at: AT.sung, piece: INSTRUMENTAL, still: true }),
	},
	{
		id: "piece-gone",
		title: "A piece that isn’t the maker’s, or isn’t ready",
		...fixture({ piece: SUNG, status: "gone" }),
	},
];
