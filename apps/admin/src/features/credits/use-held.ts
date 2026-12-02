"use client";

import { useState } from "react";

/**
 * `result` while it's loaded; while it's `undefined` (a query reloading for
 * new args), the last result loaded under the same `key`. A new `key` lets
 * go of it, so a result is never shown for something it isn't about.
 */
export function useHeld<T>(result: T | undefined, key: string): T | undefined {
	const [held, setHeld] = useState<{ key: string; result: T } | undefined>(
		undefined
	);
	if (result === undefined) {
		return held?.key === key ? held.result : undefined;
	}
	if (held?.result !== result || held.key !== key) {
		setHeld({ key, result });
	}
	return result;
}
