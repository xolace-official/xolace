/** An order that is each person's (or session's) own and holds still, since a query must answer the same twice. */
export function placeFor(ownerId: string, questionId: string): number {
	let hash = 2_166_136_261;
	for (const char of `${ownerId}:${questionId}`) {
		hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16_777_619);
	}
	return hash >>> 0;
}
