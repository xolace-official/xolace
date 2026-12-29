/** Outside the screen, which they can leave and open again before a slow save ends. */
let underWay = 0;

/** What the server has isn't yet what they asked for last. */
export const isSavingPreviews = () => underWay > 0;

/** Convex sends them in order, so the last one asked for stands. */
export async function savePreviews(save: () => Promise<unknown>) {
	underWay += 1;
	try {
		await save();
	} finally {
		underWay -= 1;
	}
}
