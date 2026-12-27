/** How far the server's clock is ahead of this phone's, as its last answer had it. */
let ahead = 0;

/** Slower than any connection that works: the question waited for one. */
const WAITED_MS = 60_000;

/** Counts the way there as the server being ahead, so a slow connection isn't late. */
export function learnServerTime(server: number, askedAt: number) {
	if (Date.now() - askedAt < WAITED_MS) {
		ahead = server - askedAt;
	}
}

/** What the server's clock says as this phone's says `phone`: what may still be done goes by it. */
export const serverTime = (phone: number) => phone + ahead;
