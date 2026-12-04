import type { api } from "@xolace/backend/api";
import {
	PIECE_CEILING_MINUTES_MAX,
	PIECE_LENGTHS_S,
} from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";

import type { AttentionItem } from "@/features/overview/attention";

/** Staff's Make settings, as `admin.makeSettings.get` sends them (#1003). */
export type MakeSettings = FunctionReturnType<
	typeof api.admin.makeSettings.get
>;

const DIGITS = /^\d+$/;
const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const PERCENT = 100;
const SECONDS_PER_MINUTE = 60;
/** Month to date past this share of the ceiling needs someone (#988). */
export const ATTENTION_SHARE = 0.8;
/** Fewer minutes left than the longest piece and the ceiling pauses Make. */
export const MIN_LEFT_MINUTES =
	Math.max(...PIECE_LENGTHS_S) / SECONDS_PER_MINUTE;

/** Month to date as a share of the ceiling: 0.84 for 84%. */
export const usedShare = ({ ceiling, monthMinutes }: MakeSettings) =>
	monthMinutes / ceiling.minutes;

/** A whole number of minutes from 1 to the server's cap, or null. */
export function ceilingFrom(text: string): number | null {
	if (!DIGITS.test(text.trim())) {
		return null;
	}
	const minutes = Number(text);
	return minutes >= 1 && minutes <= PIECE_CEILING_MINUTES_MAX ? minutes : null;
}

/** The ElevenLabs plan's monthly minutes, and a warning once the ceiling is past them. */
export function planWarning(minutes: number, planMinutes: number) {
	const plan = COUNT.format(planMinutes);
	return minutes > planMinutes
		? {
				over: true,
				text: `Past the ElevenLabs plan's ${plan} music minutes a month: pieces may fail once the plan runs out.`,
			}
		: {
				over: false,
				text: `The ElevenLabs plan has ${plan} music minutes a month.`,
			};
}

/** "842.5 of 1,000 minutes this month (84%)": charged and held pieces. */
export function usageLine(settings: MakeSettings) {
	const { ceiling, monthMinutes } = settings;
	const percent = Math.floor(usedShare(settings) * PERCENT);
	return `${COUNT.format(monthMinutes)} of ${COUNT.format(ceiling.minutes)} minutes this month (${percent}%)`;
}

const STATUS = {
	ceiling: `Paused by the ceiling: fewer than ${MIN_LEFT_MINUTES} minutes left this month.`,
	on: "On: makers can make pieces.",
	switch: "Paused by the switch: no one can start a piece.",
};

/** Whether makers can make, and if not what paused it. */
export const statusLine = ({ paused }: MakeSettings) => STATUS[paused ?? "on"];

/**
 * The Overview's "Needs attention" items for Make (#988): Make paused, and
 * month to date past {@link ATTENTION_SHARE} of the ceiling. Paused by the ceiling is one item:
 * it is past 80% by then.
 */
export function makeAttention(settings: MakeSettings): AttentionItem[] {
	const href = "/make";
	if (settings.paused === "ceiling") {
		return [
			{
				href,
				id: "make-paused",
				kind: "make",
				reason: usageLine(settings),
				title: "Make is paused by the ceiling",
			},
		];
	}
	const items: AttentionItem[] = [];
	if (settings.paused === "switch") {
		items.push({
			href,
			id: "make-paused",
			kind: "make",
			reason: statusLine(settings),
			title: "Make is paused",
		});
	}
	if (usedShare(settings) > ATTENTION_SHARE) {
		items.push({
			href,
			id: "make-ceiling",
			kind: "make",
			reason: usageLine(settings),
			title: `Past ${ATTENTION_SHARE * PERCENT}% of the monthly ceiling`,
		});
	}
	return items;
}
