import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { openingTimeAt } from "@xolace/backend/shared";
import { useMutation, useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
	HOUR_MS,
	MINUTE_MS,
	queryNow,
	useQueryNow,
} from "@/lib/convex/use-query-now";
import { dayPartAt, type Opening } from "../reflect-model";
import { reportFailure } from "./report-failure";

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
		questions: { args: { now, timeOfDay }, query: waiting },
	});
	const key = `${userId} ${timeOfDay}`;
	const kept = last?.key === key ? last.questions : undefined;
	if (!answer || answer instanceof Error) {
		return kept;
	}
	if (answer !== kept) {
		setLast({ key, questions: answer });
	}
	return answer;
}

/**
 * The questions left to ask while Reflect stays open. One they swapped away never
 * comes back, even before Xolace knows they saw it.
 */
export function useUnaskedQuestions() {
	const { userId } = useAuth();
	const questions = useOpeningQuestions();
	const [sitting, setSitting] = useState({ ids: [] as string[], userId });
	const swappedAway = sitting.userId === userId ? sitting.ids : [];
	return {
		questions: questions?.filter((q) => !swappedAway.includes(q.questionId)),
		swapAway: (opening: Opening) => {
			const id = pickedId(opening);
			if (id) {
				setSitting({ ids: [...swappedAway, id], userId });
			}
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

/** Keeps the questions on the phone while the app is open, so Reflect has one as it opens. */
export function OpeningQuestionsHost() {
	useOpeningQuestions();
	return null;
}

/**
 * Tells Xolace which picked questions were on screen, the ones swapped away too, so
 * they aren't asked again for 14 days. Each leaves the phone's own list at once: with
 * no connection, the next reflection still gets another.
 */
export function useMarkShown(
	opening: Opening | null,
	swappedAway: readonly string[]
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
	const shown = opening ? [...swappedAway, ...(id ? [id] : [])] : [];
	/** Never emptied: telling Xolace again would start a question's 14 days over. */
	const told = useRef(new Set<string>());
	const tell = useEffectEvent(() => {
		for (const questionId of shown) {
			const telling = `${userId} ${questionId}`;
			if (!told.current.has(telling)) {
				told.current.add(telling);
				mark({ questionId: questionId as Id<"opening_questions"> }).catch(
					reportFailure
				);
			}
		}
	});
	const shownKey = [userId, ...shown].join(" ");
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server (Convex) which picked questions were on screen.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the key stands for the account and the ids, a new array each render.
	useEffect(() => tell(), [shownKey]);
}
