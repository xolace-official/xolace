import { useAuth } from "@clerk/expo";
import { useRoute } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import {
	addWriter,
	dropAllWords,
	dropWords,
	forgetOtherAccounts,
	holdWords,
	keyOf,
	wordsFor,
} from "./kept-words";

export function useWordsKey(sheet: string): string | undefined {
	const { userId } = useAuth();
	return userId ? keyOf(userId, sheet) : undefined;
}

/**
 * What they wrote here before a tapped notification closed it, for the sheet to start from. Held on
 * to until it is `shown`: a sheet that still loads can be closed before they see their words.
 */
export function useWordsBack<T>(sheet: string, shown = true): T | undefined {
	const key = useWordsKey(sheet);
	const [back] = useState(() => (key ? wordsFor<T>(key) : undefined));
	// biome-ignore lint/plugin/no-unreasoned-effect: removes this sheet's words, and other accounts' words, from the module store once read.
	useEffect(() => {
		if (key && shown) {
			dropWords(key);
			forgetOtherAccounts(key);
		}
	}, [key, shown]);
	return back;
}

/**
 * Lets a tapped notification close this sheet, by keeping its words for the next `useWordsBack`:
 * for a sheet whose route `keeps words` in `SHEETS_ON_TAP`. With `stays` it is left open for now.
 */
export function useKeepsWords<T>(
	sheet: string,
	unsent: () => T | undefined,
	{ onKept, stays = false }: { onKept?: () => void; stays?: boolean } = {}
): void {
	const key = useWordsKey(sheet);
	const { key: route } = useRoute();
	const now = useEffectEvent(() => ({
		keep: () => {
			const words = unsent();
			if (words === undefined || !key) {
				return false;
			}
			holdWords(key, words);
			onKept?.();
			return true;
		},
		// Not known whose they are, they can't be kept.
		stays: stays || !key,
	}));
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the notification tap (module store) of this sheet while it is open.
	useEffect(() => addWriter(route, () => now()), [route]);
}

/**
 * Forgets every sheet's words once Clerk has loaded with no session (the root layout): a sign-out
 * from the app and a session Clerk ends on its own alike. Offline, Clerk never loads, so they wait.
 */
export function useDropWordsWhileSignedOut(signedOut: boolean) {
	// biome-ignore lint/plugin/no-unreasoned-effect: drops every held word (module store) once Clerk reports no session.
	useEffect(() => {
		if (signedOut) {
			dropAllWords();
		}
	}, [signedOut]);
}
