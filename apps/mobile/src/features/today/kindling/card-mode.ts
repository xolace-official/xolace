import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import type { PlusStatus } from "@/features/purchases/plus-status";

export type KindlingWeek = FunctionReturnType<typeof api.paths.week.get>;

/** `open`: the next session can light one, on Plus or in an open free week. */
export type KindlingEmptyMode = "open" | "pitch" | "setting-up";
export type KindlingCardMode = "live" | KindlingEmptyMode;

export function kindlingEmptyMode(s: {
	now: number;
	plus: PlusStatus;
	settingUp: object | null | undefined;
	week: KindlingWeek | undefined;
}): KindlingEmptyMode | undefined {
	if (s.plus === "loading" || s.settingUp === undefined) {
		return;
	}
	if (s.settingUp !== null) {
		return "setting-up";
	}
	if (s.plus === "plus") {
		return "open";
	}
	if (s.week === undefined) {
		return;
	}
	const open =
		s.week.status === "open" ||
		(s.week.status === "used" && s.week.nextFreeAt <= s.now);
	return open ? "open" : "pitch";
}

export function kindlingCardMode(
	kindling: object | null | undefined,
	empty: KindlingEmptyMode | undefined
): KindlingCardMode | undefined {
	if (kindling) {
		return "live";
	}
	return kindling === null ? empty : undefined;
}

export function heldEmptyMode(
	last: KindlingEmptyMode | undefined,
	next: KindlingEmptyMode | undefined
): KindlingEmptyMode | undefined {
	return next ?? last;
}
