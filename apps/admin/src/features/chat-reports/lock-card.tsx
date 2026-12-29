"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { useMutation } from "convex/react";
import { useState } from "react";
import { AskDialog, type Question } from "@/features/announcements/ask-dialog";
import { formatDateTime } from "@/features/credits/format";
import { notDone } from "./outcomes";
import type { Report } from "./report-model";
import { useSend } from "./use-send";

const LOCK: Question = {
	act: "Lock chat",
	description:
		'Both people will see "Xolace has stopped messages in this chat". This is logged with your name.',
	title: "Lock this chat?",
};
const UNLOCK: Question = {
	act: "Unlock",
	description:
		"Both people can send here again, unless something else stops them. This is logged with your name.",
	title: "Unlock this chat?",
};

/** Stops messages in the chat a report came from. Apart from closing it, before or after. */
export function LockCard({
	report: {
		_id: reportId,
		acts: { lock },
	},
}: {
	report: Pick<Report, "_id" | "acts">;
}) {
	const [asked, setAsked] = useState(LOCK);
	const [isAsking, setIsAsking] = useState(false);
	const { isSending, send, unanswered } = useSend(
		useMutation(api.admin.chatSanctions.setLock),
		{
			onDone: (_, { locked }) => ({
				kind: "success",
				title: locked ? "Chat locked" : "Chat unlocked",
			}),
			onFail: (error) =>
				notDone(
					asked === LOCK ? "Couldn't lock it" : "Couldn't unlock it",
					error
				),
		}
	);
	if (!lock) {
		return null;
	}
	const { lockedAt } = lock;
	const question = lockedAt === undefined ? LOCK : UNLOCK;

	return (
		<div className="flex flex-col items-start gap-3 rounded-lg border-2 border-line p-4">
			<strong className="text-ink">
				{lockedAt === undefined
					? "Lock this chat"
					: `Locked since ${formatDateTime(lockedAt)}`}
			</strong>
			<p>
				{lockedAt === undefined
					? "Neither of them can send here until you unlock it. They can still read. This doesn't close the report."
					: "Neither of them can send here. Closing the report doesn't unlock it."}
			</p>
			<Button
				disabled={
					isSending || (unanswered && unanswered.locked !== (question === LOCK))
				}
				focusableWhenDisabled
				onClick={() => {
					setAsked(question);
					setIsAsking(true);
				}}
				variant="outline"
			>
				{question.act}
			</Button>
			<AskDialog
				cancel="Cancel"
				onAct={() => send({ locked: asked === LOCK, reportId })}
				onOpenChange={setIsAsking}
				open={isAsking}
				question={asked}
			/>
		</div>
	);
}
