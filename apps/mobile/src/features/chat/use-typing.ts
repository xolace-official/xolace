import { api } from "@xolace/backend/api";
import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";

type Typing = NonNullable<FunctionReturnType<typeof api.chat.typing.get>>;

/** From when this phone first hears of it. The server says when it began, by its own clock. */
const SHOWN_MS = 5000;

/**
 * When each chat's typing stops showing, on this phone's own timer. Kept outside the screens:
 * the server never says that typing ran out, so one opened later is handed the old answer.
 */
const endings = new Map<string, { at: number; until: number }>();

function endOf(conversationId: string, { until }: Typing): number {
	const known = endings.get(conversationId);
	if (known?.until === until) {
		return known.at;
	}
	const at = performance.now() + SHOWN_MS;
	endings.set(conversationId, { at, until });
	return at;
}

/** An unanswered or refused query, as at sign-out, is nobody typing. */
const isTyping = (answer: unknown): answer is Typing =>
	Boolean(answer) && !(answer instanceof Error);

const NOBODY: ReadonlySet<string> = new Set();

/** In which of these chats the other person is typing. One small query each, and no more. */
export function useTyping(conversationIds: string[]): ReadonlySet<string> {
	const [typing, setTyping] = useState(NOBODY);
	const answers: Record<string, unknown> = useQueries(
		Object.fromEntries(
			conversationIds.map((conversationId) => [
				conversationId,
				{ args: { conversationId }, query: api.chat.typing.get },
			])
		)
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer hides typing once its time is up, which the server doesn't tell.
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const show = () => {
			const now = performance.now();
			const left = Object.entries(answers).flatMap(([id, answer]) => {
				const ms = isTyping(answer) ? endOf(id, answer) - now : 0;
				return ms > 0 ? [{ id, ms }] : [];
			});
			const ids = left.map(({ id }) => id);
			setTyping((before) =>
				before.size === ids.length && ids.every((id) => before.has(id))
					? before
					: new Set(ids)
			);
			if (left.length > 0) {
				timer = setTimeout(show, Math.min(...left.map(({ ms }) => ms)));
			}
		};
		show();
		return () => clearTimeout(timer);
	}, [answers]);
	return typing;
}
