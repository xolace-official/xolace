"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { AskDialog, type Question } from "@/features/announcements/ask-dialog";
import { formatDateTime } from "@/features/credits/format";
import { OUTCOME_LABEL, type Report } from "./report-model";
import { FOCUS_ID, useFocusNext } from "./use-focus-next";
import { useSend } from "./use-send";

type Action = Extract<Report["action"], "dismiss" | "hide">;
interface Choice {
	ask: Question;
	isDestructive?: boolean;
	label: string;
	what: string;
}

const HIDE: Choice = {
	ask: {
		act: "Hide message",
		description:
			'Both people will see "Removed by Xolace" in its place. It can\'t be put back. This is logged with your name.',
		title: "Hide this message?",
	},
	isDestructive: true,
	label: "Hide message",
	what: 'Removes the message for both people. They see "Removed by Xolace". Closes this report as upheld.',
};
/** The same decision once there is nothing left to take away. */
const UPHOLD: Choice = {
	ask: {
		act: "Uphold",
		description:
			"It closes as upheld. Nothing changes in the chat. This is logged with your name.",
		title: "Uphold this report?",
	},
	label: "Uphold",
	what: "Nobody can read this message any more, so nothing changes in the chat. Closes this report as upheld.",
};
const DISMISS: Choice = {
	ask: {
		act: "Dismiss",
		description:
			"It closes with nothing done, and can't be opened again. This is logged with your name.",
		title: "Dismiss this report?",
	},
	label: "Dismiss",
	what: "Closes this report with nothing done. A message that was already removed stays removed.",
};

function sayClosed({
	action,
	at,
	changed,
}: FunctionReturnType<typeof api.admin.chatReports.decide>) {
	const outcome = OUTCOME_LABEL[action].toLowerCase();
	if (changed) {
		toast.success(`Report ${outcome}`);
	} else {
		toast.info("This was closed already", {
			description: `It was ${outcome} on ${formatDateTime(at)}. Nothing changed.`,
		});
	}
}
const sayNotClosed = () =>
	toast.error("Couldn't close it", {
		description: "Check your connection and try again.",
	});

/** The two ways to close a report. Nothing once it is closed. */
export function DecideSection({ report }: { report: Report }) {
	const { _id: reportId, message, status } = report;
	const isOpen = status === "open";
	const [asking, setAsking] = useState<Action>();
	const { isSending, send } = useSend(
		useMutation(api.admin.chatReports.decide),
		{ onDone: sayClosed, onFail: sayNotClosed }
	);
	useFocusNext(isOpen, FOCUS_ID.outcome);
	if (!isOpen) {
		return null;
	}
	const choices = {
		dismiss: DISMISS,
		hide: message === "shown" ? HIDE : UPHOLD,
	};

	const button = (action: Action): ReactNode => {
		const { isDestructive, label, what } = choices[action];
		return (
			<div className="flex flex-col items-start gap-2">
				<Button
					aria-describedby={`what-${action}`}
					disabled={isSending}
					focusableWhenDisabled
					onClick={() => setAsking(action)}
					variant={isDestructive ? "destructive" : "outline"}
				>
					{label}
				</Button>
				<p className="type-small text-ink-muted" id={`what-${action}`}>
					{what}
				</p>
			</div>
		);
	};

	return (
		<div className="flex flex-col gap-5">
			{message === undefined ? (
				<p>
					There's no message to hide here. If something needs doing about this
					person, leave the report open and add a note.
				</p>
			) : (
				button("hide")
			)}
			{button("dismiss")}
			{(["hide", "dismiss"] as const).map((action) => (
				<AskDialog
					cancel="Cancel"
					destructive={choices[action].isDestructive}
					key={action}
					onAct={() => send({ action, reportId })}
					onOpenChange={(isAsked) => setAsking(isAsked ? action : undefined)}
					open={asking === action}
					question={choices[action].ask}
				/>
			))}
		</div>
	);
}
