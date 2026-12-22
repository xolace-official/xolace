import { create } from "zustand";

/**
 * "Make a piece for this kit" (#1239): the kit maker hands the composer its
 * kit's "for when…" to start from, under a random key the route carries, so
 * the words themselves never sit in a route. In memory only, and one kit at a
 * time.
 */
const useAsked = create<{ description: string; key: string } | null>()(
	() => null
);

export function askForKitPiece(key: string, description: string) {
	useAsked.setState({ description, key }, true);
}

/** What the composer opened with this key starts from; blank for another's. */
export const useKitPieceDescription = (key: string | null): string =>
	useAsked((asked) => (asked && asked.key === key ? asked.description : ""));

/** A wipe on this device: the line goes with the composer's words. */
export const forgetKitPiece = () => useAsked.setState(null, true);
