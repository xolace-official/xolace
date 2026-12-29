"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { AskDialog, type Question } from "@/features/announcements/ask-dialog";
import { formatDateTime } from "@/features/credits/format";
import type { Report } from "./report-model";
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
	const lift = useSend(useMutation(api.admin.chatReports.liftPause));
	const [isAsking, setIsAsking] = useState(false);
	const [isSending, setIsSending] = useState(false);
	if (pausedAt === undefined) {
		return null;
	}

	async function act() {
		setIsAsking(false);
		setIsSending(true);
		try {
			await lift({ reportId });
			toast.success("Pause lifted");
		} catch {
			toast.error("Couldn't lift it", {
				description: "Check your connection and try again.",
			});
		}
		setIsSending(false);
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
				onClick={() => setIsAsking(true)}
				variant="outline"
			>
				Lift the pause
			</Button>
			<AskDialog
				cancel="Cancel"
				onAct={act}
				onOpenChange={setIsAsking}
				open={isAsking}
				question={ASK}
			/>
		</div>
	);
}
