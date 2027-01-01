const IDEAS = [
	"Wren",
	"River",
	"Lumen",
	"Briar",
	"Haze",
	"Cove",
	"Sage",
	"Dusk",
	"Cedar",
	"Vale",
	"Fern",
	"Ash",
	"Reed",
	"Birch",
	"Lyra",
	"Haven",
] as const;

const ideaCount = IDEAS.length;

export const ideaAt = (at: number): string => {
	const i = ((at % ideaCount) + ideaCount) % ideaCount;
	return IDEAS[i] ?? IDEAS[0];
};

/**
 * Where a name sits among the ideas. One that isn't there (each account is given a name) gets a
 * place of its own that never changes, so its photo doesn't either.
 */
export const ideaIndex = (name: string): number => {
	const at = (IDEAS as readonly string[]).indexOf(name);
	return at >= 0
		? at
		: [...name].reduce((sum, c) => sum + (c.codePointAt(0) ?? 0), 0) %
				ideaCount;
};

export const suggestName = (): string =>
	ideaAt(Math.floor(Math.random() * ideaCount));
