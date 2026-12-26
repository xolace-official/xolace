/** How long a text set from here can take to reach the native field. Nobody enters a word so fast. */
export const CLEAR_TAKES_MS = 100;

/**
 * iOS puts in the correction it was highlighting just after a finger lifts from Send: 4 to 20 ms
 * after, measured on iOS 18. A key pressed next takes 60 ms or more.
 */
export const CORRECTS_WITHIN_MS = 30;

/** What the field said it held, and when that was so: under load it is heard much later. */
export interface Change {
	madeAt: number;
	text: string;
}

/** How many letters go or come between two texts, as one piece. */
export function between(a: string, b: string): number {
	"worklet";
	const most = Math.min(a.length, b.length);
	let head = 0;
	while (head < most && a[head] === b[head]) {
		head += 1;
	}
	let tail = 0;
	while (tail < most - head && a.at(-1 - tail) === b.at(-1 - tail)) {
		tail += 1;
	}
	return a.length + b.length - 2 * (head + tail);
}
