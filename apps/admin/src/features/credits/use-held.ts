"use client";

import { useRef } from "react";

/**
 * `result` while it's loaded; while it's `undefined` (a query reloading for
 * new args), the last result loaded under the same `key`. A new `key` lets
 * go of it, so a result is never shown for something it isn't about.
 */
export function useHeld<T>(result: T | undefined, key: string): T | undefined {
	const held = useRef<{ key: string; result: T } | undefined>(undefined);
	if (result !== undefined) {
		held.current = { key, result };
		return result;
	}
	return held.current?.key === key ? held.current.result : undefined;
}
