/**
 * The app lock's timeout choices (#1138), in the picker's order. The app lock owns what
 * each one means (`features/app-lock/app-lock-setting.ts`), Settings its words
 * (`features/settings/privacy/copy.ts`). Both key their tables by these ids, so neither
 * can add or drop a choice alone.
 */
export const LOCK_TIMEOUT_IDS = [
	"immediately",
	"1_minute",
	"5_minutes",
	"15_minutes",
	"1_hour",
] as const;

/** How long Xolace may stay in the background before it locks again. */
export type LockTimeout = (typeof LOCK_TIMEOUT_IDS)[number];
