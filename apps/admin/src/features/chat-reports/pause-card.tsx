"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { AskDialog, type Question } from "@/features/announcements/ask-dialog";
import { formatDateTime } from "@/features/credits/format";
import type { Report } from "./report-model";
import { FOCUS_ID, useFocusNext } from "./use-focus-next";
import { useSend } from "./use-send";

const ASK: Question = {
	act: "Lift the pause",
	description:
		"Seekers can find and ask them again. Requests declined during the pause don't come back. Reports made before now won't pause them again. This is logged with your name.",
	title: "Lift the pause?",
};

/** On any report about a Xolacer that nobody can find now. */
export function PauseCard({
	report: { _id: reportId, pausedAt },
}: {
	report: Pick<Report, "_id" | "pausedAt">;
}) {
	const [isAsking, setIsAsking] = useState(false);
	const { isSending, send } = useSend(
		useMutation(api.admin.chatReports.liftPause),
		{
			onDone: () => toast.success("Pause lifted"),
			onFail: () =>
				toast.error("Couldn't lift it", {
					description: "Check your connection and try again.",
				}),
		}
	);
	useFocusNext(pausedAt !== undefined, FOCUS_ID.about);
	if (pausedAt === undefined) {
		return null;
	}

	return (
		<div className="flex flex-col items-start gap-3 rounded-lg border-2 border-line p-4">
			<strong className="text-ink">
				Paused since {formatDateTime(pausedAt)}
			</strong>
			<p>
				Two seekers reported them, so nobody can find or ask them. Their chats
				go on. Closing a report doesn't lift this.
			</p>
			<Button
				disabled={isSending}
				focusableWhenDisabled
				onClick={() => setIsAsking(true)}
				variant="outline"
			>
				Lift the pause
			</Button>
			<AskDialog
				cancel="Cancel"
				onAct={() => send({ reportId })}
				onOpenChange={setIsAsking}
				open={isAsking}
				question={ASK}
			/>
		</div>
	);
}
