import { resetWithAccount } from "./storage/account-device-data";

/**
 * Words of a sheet that closed before they were sent: a tapped notification closed it (#1420), or
 * Android did, on a swipe (#1067). They come back the next time the same person opens the same
 * sheet. In memory only, so they never outlive the app, and in no log.
 */
const held = new Map<string, unknown>();

const accountOf = (key: string) => key.slice(0, key.indexOf("|"));

/** Whose words, and in which sheet: about whom or what is part of its name. */
export const keyOf = (account: string, sheet: string): string =>
	`${account}|${sheet}`;

export const holdWords = (key: string, words: unknown): void => {
	held.set(key, words);
};

/** Pure, so a state initializer can read it. */
export const wordsFor = <T>(key: string): T | undefined =>
	held.get(key) as T | undefined;

/** Once a sheet has its words back, they're its own again. */
export const dropWords = (key: string): void => {
	held.delete(key);
};

/** So that words left before a sign-out don't wait in memory for the next person. */
export const forgetOtherAccounts = (key: string): void => {
	for (const other of held.keys()) {
		if (accountOf(other) !== accountOf(key)) {
			held.delete(other);
		}
	}
};

/** Signing out forgets them all, so even the same account signing back in starts afresh. */
export const dropAllWords = (): void => {
	held.clear();
};
// "Delete all my data" and account deletion too.
resetWithAccount(dropAllWords);

/** An open sheet that holds words. */
export interface Writer {
	/** Holds what they wrote, and says whether there was anything. */
	keep: () => boolean;
	/** For now it has to stay open: it is sending, or shows crisis help. */
	stays: boolean;
}

/** By the key of the sheet's route. */
const writers = new Map<string, () => Writer>();

export function addWriter(route: string, now: () => Writer): () => void {
	writers.set(route, now);
	return () => {
		if (writers.get(route) === now) {
			writers.delete(route);
		}
	};
}

/** Closing it loses nothing. A sheet nobody made a writer may hold words, so it can't. */
export const canLetGo = (route: string | undefined): boolean =>
	route !== undefined && writers.get(route)?.().stays === false;

/** Before these close. True if any of them had words. */
export const keepWordsOf = (routes: readonly string[]): boolean =>
	routes.map((route) => writers.get(route)?.().keep()).includes(true);

/** Said once a tap has closed a sheet with words in it. */
export const KEPT = {
	body: "It's there when you open this again.",
	title: "We kept what you wrote",
};
