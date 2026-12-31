import { useQuery } from "convex/react";
import type {
	FunctionArgs,
	FunctionReference,
	FunctionReturnType,
} from "convex/server";
import { useState } from "react";

/**
 * `useStableQuery`, but never with an answer given for another `owner`: the account or
 * thing the answer belongs to.
 */
export function useStableQueryOf<Query extends FunctionReference<"query">>(
	owner: string | null,
	query: Query,
	args: FunctionArgs<Query> | "skip"
): FunctionReturnType<Query> | undefined {
	const live = useQuery(query, args);
	const [held, setHeld] = useState({ answer: live, owner });
	const kept = held.owner === owner ? held.answer : undefined;
	const answer = live === undefined ? kept : live;

	if (held.owner !== owner || held.answer !== answer) {
		setHeld({ answer, owner });
	}

	return answer;
}
