import { usePostHog } from "posthog-react-native";
import { useEffect, useEffectEvent } from "react";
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
	entry,
	quoted,
	short,
	words,
}: {
	active: boolean;
	/** Where this composer opens from, unless Make again or its like opened it. */
	entry: "make_tab" | "kindling" | "kit";
	quoted: Quote | null;
	/** The balance, when it can't cover the price; null otherwise. */
	short: number | null;
	words: Words;
}) {
	const posthog = usePostHog();
	const { status } = usePlusEntitlement();
	const wroteAny = useEffectEvent(() => hadWords(words));
	// The plan when the visit opens, without reopening it when it loads.
	const planNow = useEffectEvent(() => status);

	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the composer opened, and on leaving that it was left.
	useEffect(() => {
		if (!active) {
			return;
		}
		trackComposerOpened(posthog, enterComposer(entry), planNow());
		return () => {
			if (leaveComposer()) {
				trackComposerLeft(posthog, wroteAny());
			}
		};
	}, [active, entry, posthog]);

	const { lengthS } = words;
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the first time a visit is short of credits.
	useEffect(() => {
		if (!active || short === null || status === "loading") {
			return;
		}
		const cameBy = firstShort();
		if (cameBy) {
			trackShortShown(posthog, {
				entry: cameBy,
				lengthS,
				plan: status,
				price: priceToSend(lengthS, quoted),
				total: short,
			});
		}
	}, [active, short, status, lengthS, quoted, posthog]);
}
