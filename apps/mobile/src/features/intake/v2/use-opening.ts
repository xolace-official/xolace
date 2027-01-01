import { useState } from "react";
import type { Mood } from "@/components/xolace-face/pose";
import { useTypedLine } from "@/components/xolace-face/use-typed-line";
import { INTAKE_COPY } from "@/features/intake/v2/copy";

const COPY = INTAKE_COPY.ask;

export type QuickReply = (typeof COPY.replies)[number];

/** What Flux is saying on the first screen: the question, or their answer to a quick reply. */
export function useOpening() {
	const [reply, setReply] = useState<QuickReply | null>(null);
	const line = reply ? reply.answer : COPY.question;
	const typed = useTypedLine(line);
	const rest: Mood = reply ? "warm" : "idle";
	return {
		line,
		mood: typed.done ? rest : "talking",
		reply,
		setReply,
		typed,
	} as const;
}

export type Opening = ReturnType<typeof useOpening>;
