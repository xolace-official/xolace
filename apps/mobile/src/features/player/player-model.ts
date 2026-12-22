import type { PlusStatus } from "@/features/purchases/plus-status";
import type { SleepChoice, SleepTimer } from "@/lib/now-playing/sleep-timer";
import { SLEEP_FADE_S } from "@/lib/now-playing/sleep-timer";
import { PLAYER_COPY } from "./copy";
import type { SungWord } from "./lyrics/lyrics-model";
import { fmtVo } from "./player-format";

export interface BoundTrackFields {
	attributionText?: string;
	durationSec: number;
	family: "support" | "music";
	narrators?: string[];
	peaks?: number[];
	showCrisisLine: boolean;
	thumbUrl: string;
	title: string;
}

export interface PlayerTrack {
	attribution?: string;
	coverUrl?: string;
	crisis: boolean;
	durationSec: number;
	isMusic: boolean;
	label: string;
	/**
	 * A sung piece's timed words (#1006), which the lyrics shape into rows at
	 * the reader's text size; an instrumental has none.
	 */
	lyrics?: readonly SungWord[];
	peaks: readonly number[] | null;
	/** A piece's default cover (#1006), where there is no art: its two stops. */
	tint?: readonly [string, string];
	title: string;
}

function trackLabel(
	family: BoundTrackFields["family"],
	narrators?: readonly string[]
): string {
	const kind = PLAYER_COPY.family[family];
	return family === "support" && narrators?.length
		? `${kind} · ${narrators.join(", ")}`
		: kind;
}

const waveformPeaks = (
	t: Pick<BoundTrackFields, "family" | "peaks">
): readonly number[] | null =>
	t.family === "support" && t.peaks && t.peaks.length > 0 ? t.peaks : null;

export function toPlayerTrack(t: BoundTrackFields): PlayerTrack {
	return {
		attribution: t.attributionText || undefined,
		coverUrl: t.thumbUrl || undefined,
		crisis: t.showCrisisLine,
		durationSec: t.durationSec,
		isMusic: t.family === "music",
		label: trackLabel(t.family, t.narrators),
		peaks: waveformPeaks(t),
		title: t.title,
	};
}

export type TrackAccess = "loading" | "locked" | "open";

/**
 * Whether a library track may play. Without Xolace+ only one opened from a
 * twig may, until the server refuses it: it alone knows whether the twig's
 * kindling is still active (ADR 0021).
 */
export function trackAccess(input: {
	plus: PlusStatus;
	refused?: boolean;
	stepId: string | undefined;
}): TrackAccess {
	if (input.plus !== "free") {
		return input.plus === "plus" ? "open" : "loading";
	}
	return input.stepId && !input.refused ? "open" : "locked";
}

export type PlayerStatus = "gated" | "loading" | "gone" | "error" | "ready";

export function playerStatus(input: {
	access: TrackAccess;
	error: boolean;
	track: unknown;
}): PlayerStatus {
	if (input.access === "locked") {
		return "gated";
	}
	if (input.access === "loading") {
		return "loading";
	}
	if (input.error) {
		return "error";
	}
	if (input.track === undefined) {
		return "loading";
	}
	return input.track === null ? "gone" : "ready";
}

export const skipTarget = (position: number, by: number, duration: number) =>
	Math.max(0, Math.min(duration || position + by, position + by));

export function snapToBar(f: number, bars: number): number {
	"worklet";
	return bars > 0 ? Math.round(f * bars) / bars : f;
}

const SEEK_SETTLE_MS = 3000;
const SEEK_LANDED_S = 1;

export interface Seek {
	at: number;
	to: number;
}

export function settledPosition(
	position: number,
	seek: Seek | null,
	now: number
): number {
	if (
		!seek ||
		now - seek.at >= SEEK_SETTLE_MS ||
		Math.abs(position - seek.to) <= SEEK_LANDED_S
	) {
		return position;
	}
	return seek.to;
}

export function tickIndex(f: number, duration: number, every: number): number {
	"worklet";
	return Math.floor((f * duration) / every);
}

const MINUTE = 60;

export function sleepPill(t: Pick<SleepTimer, "choice" | "left">): string {
	if (t.choice === "off") {
		return "";
	}
	if (t.choice === "end") {
		return PLAYER_COPY.sleepEnd;
	}
	const left = Math.ceil(Math.max(0, t.left));
	if (left >= MINUTE) {
		return `${Math.ceil(left / MINUTE)} min`;
	}
	return `0:${String(left).padStart(2, "0")}`;
}

export function sleepVoice(t: Pick<SleepTimer, "choice" | "left">): string {
	if (t.choice === "off") {
		return `${PLAYER_COPY.sleepTitle}, off`;
	}
	if (t.choice === "end") {
		return `${PLAYER_COPY.sleepTitle}, end of track`;
	}
	const secs = Math.ceil(Math.max(0, t.left));
	const left = secs >= MINUTE ? Math.ceil(secs / MINUTE) * MINUTE : secs;
	return `${PLAYER_COPY.sleepTitle}, ${fmtVo(left)} left`;
}

export const sleepFading = (t: Pick<SleepTimer, "choice" | "left">) =>
	typeof t.choice === "number" && t.left <= SLEEP_FADE_S;

export const SLEEP_MENU: readonly { key: SleepChoice; label: string }[] = [
	{ key: "off", label: PLAYER_COPY.sleepOff },
	...PLAYER_COPY.sleepChoices,
];

export const showsLength = (track: PlayerTrack, repeat: boolean) =>
	track.isMusic && repeat;
