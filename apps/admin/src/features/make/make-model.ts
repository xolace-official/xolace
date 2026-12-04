import type { api } from "@xolace/backend/api";
import { PIECE_CEILING_MINUTES_MAX } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";

import type { AttentionItem } from "@/features/overview/attention";

/** Staff's Make settings, as `admin.makeSettings.get` sends them (#1003). */
export type MakeSettings = FunctionReturnType<
	typeof api.admin.makeSettings.get
>;

const DIGITS = /^\d+$/;
const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const PERCENT = 100;
/** Month to date past this share of the ceiling needs someone (#988). */
const ATTENTION_SHARE = 0.8;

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
export function usageLine({ ceiling, monthMinutes }: MakeSettings) {
	const percent = Math.floor((monthMinutes / ceiling.minutes) * PERCENT);
	return `${COUNT.format(monthMinutes)} of ${COUNT.format(ceiling.minutes)} minutes this month (${percent}%)`;
}

const STATUS = {
	ceiling: "Paused by the ceiling: fewer than 3 minutes left this month.",
	on: "On: makers can make pieces.",
	switch: "Paused by the switch: no one can start a piece.",
} as const;

/** Whether makers can make, and if not what paused it. */
export const statusLine = ({ paused }: MakeSettings) => STATUS[paused ?? "on"];

/**
 * The Overview's "Needs attention" items for Make (#988): Make paused, and
 * month to date past 80% of the ceiling. Paused by the ceiling is one item:
 * it is past 80% by then.
 */
export function makeAttention(settings: MakeSettings): AttentionItem[] {
	const items: AttentionItem[] = [];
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
	if (settings.paused === "switch") {
		items.push({
			href,
			id: "make-paused",
			kind: "make",
			reason: statusLine(settings),
			title: "Make is paused",
		});
	}
	if (settings.monthMinutes > settings.ceiling.minutes * ATTENTION_SHARE) {
		items.push({
			href,
			id: "make-ceiling",
			kind: "make",
			reason: usageLine(settings),
			title: "Past 80% of the monthly ceiling",
		});
	}
	return items;
}
