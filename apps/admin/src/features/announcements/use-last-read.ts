import { useState } from "react";

/**
 * What a query answers, and the last thing it had. It has no answer for a moment when sign-in is
 * refreshed: then it is still what it was, so a form over it stays. `undefined`: never answered.
 */
export function useLastRead<T>(answer: T | null | undefined): {
	current: T | null | undefined;
	last: T | null;
} {
	const [read, setRead] = useState<{
		current: T | null | undefined;
		last: T | null;
	}>({ current: undefined, last: null });
	if (answer !== undefined && answer !== read.current) {
		const now = { current: answer, last: answer ?? read.last };
		setRead(now);
		return now;
	}
	return read;
}
