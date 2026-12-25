/** How long a text set from here can take to reach the native field. Nobody enters a word so fast. */
export const CLEAR_TAKES_MS = 100;

/** What the field said it held, and when that was so: under load it is heard much later. */
export interface Change {
	madeAt: number;
	text: string;
}
