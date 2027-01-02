import { api } from "@xolace/backend/api";
import { type ConvexReactClient, useConvex } from "convex/react";
import { useEffect } from "react";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { CHAT_V1 } from "@/lib/chat-v1";
import { HOUR_MS, MINUTE_MS, queryNow } from "@/lib/convex/use-query-now";
import { KINDLING_KINDS, utcClock } from "./use-today-modules";

/** Long enough for Today to mount and ask for itself; the two then share one subscription. */
export const EARLY_MS = 10_000;

interface Question {
	onUpdate: (callback: () => void) => () => void;
}

/** Subscribes until the returned function is called, or for `EARLY_MS`. */
function ask(questions: Question[]): () => void {
	const stops = questions.map((q) => q.onUpdate(() => undefined));
	const letGo = () => {
		clearTimeout(timer);
		for (const stop of stops.splice(0)) {
			stop();
		}
	};
	const timer = setTimeout(letGo, EARLY_MS);
	return letGo;
}

/**
 * What `todayReady` waits for. The arguments must be the ones Today asks with: any other is a
 * second question to the server, and Today still waits for its own (`use-early-today.test.ts`).
 * Not here: the campfire's stats and the roster, costly reads Today makes once it knows they are
 * needed.
 */
function todayQuestions(convex: ConvexReactClient): Question[] {
	const now = queryNow(HOUR_MS);
	return [
		convex.watchQuery(api.profile.getSummary, { now }),
		convex.watchQuery(api.sessions.getActive, {}),
		convex.watchQuery(api.paths.getActive, { now, ...KINDLING_KINDS }),
		convex.watchQuery(api.paths.settingUp.get, { withFree: true }),
		convex.watchQuery(api.cohort.getWeeklyCohortCard, { now }),
		convex.watchQuery(api.browse.hub.getNewShelf, utcClock()),
		...(CHAT_V1
			? [
					convex.watchQuery(api.chat.reads.status, {}),
					convex.watchQuery(api.age.declarations.status, { now }),
				]
			: []),
	];
}

/**
 * For the root layout: asks Today's first questions once the account can be read, while the root
 * gate still waits and before Today mounts, so their answers are there, or on the way, when it does.
 */
export function useEarlyToday(asks: boolean): void {
	const convex = useConvex();
	const free = usePlusEntitlement().status === "free";
	// biome-ignore lint/plugin/no-unreasoned-effect: Convex subscriptions held from sign-in until Today has its own.
	useEffect(() => {
		if (asks) {
			return ask(todayQuestions(convex));
		}
	}, [asks, convex]);
	// biome-ignore lint/plugin/no-unreasoned-effect: the same for the free week, which Today asks about only for free users.
	useEffect(() => {
		if (asks && free) {
			return ask([
				convex.watchQuery(api.paths.week.get, { now: queryNow(MINUTE_MS) }),
			]);
		}
	}, [asks, convex, free]);
}
