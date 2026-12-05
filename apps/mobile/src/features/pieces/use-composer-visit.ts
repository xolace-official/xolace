import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import {
	trackComposerLeft,
	trackComposerOpened,
	trackShortShown,
} from "@/lib/piece-analytics";
import { enterComposer, firstShort, leaveComposer } from "./composer-visit";
import { priceToSend, type Quote } from "./pieces-model";
import { lyricsToSend, type Words } from "./words-model";

/** Whether the maker had written anything: a description, lyrics or a plan. */
const hadWords = (words: Words) =>
	words.description.trim() !== "" ||
	lyricsToSend(words) !== undefined ||
	words.sections !== null;

/**
 * The composer's visit events (#1011): opened on mount (with the plan,
 * unless it is still loading), left on unmount
 * when no piece started, and once a visit, short of credits while generate
 * is off for it (never while the plan is still loading: it isn't "free"
 * yet). Only for the composer (`active`).
 */
export function useComposerVisit({
	active,
	kindling,
	quoted,
	short,
	words,
}: {
	active: boolean;
	kindling: boolean;
	quoted: Quote | null;
	/** The balance, when it can't cover the price; null otherwise. */
	short: number | null;
	words: Words;
}) {
	const posthog = usePostHog();
	const { status } = usePlusEntitlement();
	const latest = useRef(words);
	useEffect(() => {
		latest.current = words;
	}, [words]);
	// The plan when the visit opens, without reopening it when it loads.
	const planAtOpen = useRef(status);
	useEffect(() => {
		planAtOpen.current = status;
	}, [status]);

	useEffect(() => {
		if (!active) {
			return;
		}
		trackComposerOpened(
			posthog,
			enterComposer(kindling ? "kindling" : "make_tab"),
			planAtOpen.current
		);
		return () => {
			if (leaveComposer()) {
				trackComposerLeft(posthog, hadWords(latest.current));
			}
		};
	}, [active, kindling, posthog]);

	const { lengthS } = words;
	useEffect(() => {
		if (!active || short === null || status === "loading") {
			return;
		}
		const entry = firstShort();
		if (entry) {
			trackShortShown(posthog, {
				entry,
				lengthS,
				plan: status,
				price: priceToSend(lengthS, quoted),
				total: short,
			});
		}
	}, [active, short, status, lengthS, quoted, posthog]);
}
