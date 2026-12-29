import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { openingTimeAt } from "@xolace/backend/shared";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useEffectEvent } from "react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import type { Opening } from "../reflect-model";
import { reportFailure } from "./report-failure";

const { markShown, waiting } = api.openingQuestions.pick;

/**
 * The questions Xolace may ask now, the next one first. Undefined until they
 * arrive: Reflect then asks its built-in question and never waits for them. Not
 * `useStableQuery`, whose last answer could be the last account's.
 */
export function useOpeningQuestions() {
	const now = useQueryNow(HOUR_MS);
	return useQuery(waiting, {
		now,
		timeOfDay: openingTimeAt(new Date(now).getHours()),
	});
}

/** Keeps the questions on the phone while the app is open, so Reflect has one as it opens. */
export function OpeningQuestionsHost() {
	useOpeningQuestions();
	return null;
}

/**
 * Tells Xolace a picked question was on screen, so it isn't asked again for 14
 * days. It leaves the phone's own list at once: with no connection, the next
 * reflection still gets another.
 */
export function useMarkShown(opening: Opening | null) {
	const mark = useMutation(markShown).withOptimisticUpdate(
		(store, { questionId }) => {
			for (const { args, value } of store.getAllQueries(waiting)) {
				store.setQuery(
					waiting,
					args,
					value?.filter((q) => q.questionId !== questionId)
				);
			}
		}
	);
	const shown = opening?.source === "picked" ? opening.ref : undefined;
	const tell = useEffectEvent((questionId: string) => {
		mark({ questionId: questionId as Id<"opening_questions"> }).catch(
			reportFailure
		);
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server (Convex) which picked question is on screen.
	useEffect(() => {
		if (shown) {
			tell(shown);
		}
	}, [shown]);
}
