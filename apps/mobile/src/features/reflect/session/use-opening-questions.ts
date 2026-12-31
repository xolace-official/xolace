import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { openingTimeAt } from "@xolace/backend/shared";
import { useMutation, useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useEffectEvent, useState } from "react";
import {
	HOUR_MS,
	MINUTE_MS,
	queryNow,
	useQueryNow,
} from "@/lib/convex/use-query-now";
import { dayPartAt, type Opening } from "../reflect-model";
import { reportFailure } from "./report-failure";
import { usePutAside } from "./use-put-aside";

const { markShown, waiting } = api.openingQuestions.pick;
/** Every time zone's hours start on one of these. */
const QUARTER_MS = 15 * MINUTE_MS;

type Questions = FunctionReturnType<typeof waiting>;

/**
 * The questions Xolace may ask now, the next one first. Undefined until they
 * arrive, or if they can't: Reflect then asks its built-in question and never
 * waits for them. `useQueries` hands an error back, where `useQuery` would throw
 * it over the whole app. The last answer stands while the next hour's loads or
 * fails to. It is dropped on a change of account or part of the day, which
 * `useStableQuery` would keep it through.
 */
export function useOpeningQuestions(): Questions | undefined {
	const { userId } = useAuth();
	const [last, setLast] = useState<{
		key: string;
		questions: Questions;
	} | null>(null);
	const at = useQueryNow(QUARTER_MS);
	const now = queryNow(HOUR_MS, at);
	const timeOfDay = openingTimeAt(new Date(at).getHours());
	const { questions: answer } = useQueries({
		questions: {
			// Naming the account keeps the last one's questions from answering for this one.
			args: { ...(userId ? { clerkUserId: userId } : {}), now, timeOfDay },
			query: waiting,
		},
	});
	const key = `${userId} ${timeOfDay}`;
	const kept = last?.key === key ? last.questions : undefined;
	if (!answer || answer instanceof Error) {
		return kept;
	}
	if (answer !== last?.questions) {
		setLast({ key, questions: answer });
	}
	return answer;
}

/**
 * What Reflect may still ask while it stays open. A question they swapped away, of
 * any kind, never comes back, even before Xolace knows they saw it, nor one already
 * marked shown: a list kept past its hour still has it. The built-in one does, when
 * there is nothing else. A monthly or library one is put aside for good.
 */
export function useLeftToAsk(late: boolean) {
	const { userId } = useAuth();
	const questions = useOpeningQuestions();
	const putAside = usePutAside();
	const [sitting, setSitting] = useState({
		swapped: [] as Opening[],
		userId,
	});
	const swapped = sitting.userId === userId ? sitting.swapped : [];
	const [told, setTold] = useState({ ids: [] as string[], userId });
	const marked = told.userId === userId ? told.ids : [];
	const swappedAway = swapped.flatMap((opening) => pickedId(opening) ?? []);
	const gone = (source: Opening["source"]) =>
		swapped.some((opening) => opening.source === source);
	return {
		late: late && !gone("late"),
		/** Picked questions Xolace has been told they saw. */
		marked,
		/** The built-in question was swapped away too. */
		noDefault: gone("default"),
		noteMarked: (ids: string[]) =>
			setTold({ ids: [...marked, ...ids], userId }),
		questions: questions?.filter(
			(q) =>
				!(
					[...swappedAway, ...marked].includes(q.questionId) ||
					swapped.some((opening) => opening.text === q.text)
				)
		),
		swapAway: (opening: Opening) => {
			putAside(opening);
			setSitting({ swapped: [...swapped, opening], userId });
		},
		swappedAway,
	};
}

const pickedId = ({ ref, source }: Opening) =>
	source === "picked" ? ref : undefined;

/** Which part of which day it is, kept current. */
export function useDayPart(late: boolean): string {
	return dayPartAt(new Date(useQueryNow(QUARTER_MS)), late);
}

/**
 * Keeps the questions on the phone while the app is open, so Reflect has one as it
 * opens. Mounted from onboarding on: the question built on it then arrives in the same
 * update that ends it, before anyone can get to Reflect.
 */
export function OpeningQuestionsHost() {
	useOpeningQuestions();
	return null;
}

/**
 * Tells Xolace which picked questions were on screen, so they aren't asked again for
 * 14 days: `opening`, and the ones swapped away, which they must have seen. Each is
 * told once: again would start its 14 days over. It leaves the phone's own list at
 * once: with no connection, the next reflection still gets another.
 */
export function useMarkShown(
	opening: Opening | null,
	{
		marked,
		noteMarked,
		swappedAway,
	}: Pick<
		ReturnType<typeof useLeftToAsk>,
		"marked" | "noteMarked" | "swappedAway"
	>
) {
	const { userId } = useAuth();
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
	const id = opening && pickedId(opening);
	const shown = [...swappedAway, ...(id ? [id] : [])];
	const tell = useEffectEvent(() => {
		const untold = shown.filter((questionId) => !marked.includes(questionId));
		for (const questionId of untold) {
			mark({
				clerkUserId: userId ?? undefined,
				questionId: questionId as Id<"opening_questions">,
			}).catch(reportFailure);
		}
		if (untold.length > 0) {
			noteMarked(untold);
		}
	});
	const shownKey = [userId, ...shown].join(" ");
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server (Convex) which picked questions were on screen.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the key stands for the account and the ids, a new array each render.
	useEffect(() => tell(), [shownKey]);
}
