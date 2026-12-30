"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { useMutation } from "convex/react";
import { useState } from "react";
import { Section } from "@/features/credits/section";
import { DecideDialog, runningUntil } from "./decide-dialog";
import { type Action, DECISIONS, offeredOn, restrictsToo } from "./decisions";
import { notDone, saidOf, strikesOf } from "./outcomes";
import type { Report } from "./report-model";
import { FOCUS_ID, useFocusNext } from "./use-focus-next";
import { useSend } from "./use-send";

interface Asked {
	action: Action;
	/** Counted, so that asking the same again starts anew. */
	time: number;
}

/** The ways to close a report, the ban apart from the rest. Nothing once it is closed. */
export function DecideSection({ report }: { report: Report }) {
	const { _id: reportId, acts, status } = report;
	const isOpen = status === "open";
	const [asked, setAsked] = useState<Asked | null>(null);
	const [isAsking, setIsAsking] = useState(false);
	const { isSending, send, unanswered } = useSend(
		useMutation(api.admin.chatReports.decide),
		{ onDone: saidOf, onFail: (error) => notDone("Couldn't close it", error) }
	);
	useFocusNext(isOpen, FOCUS_ID.outcome);
	if (!isOpen) {
		return null;
	}
	const { actions, canBan, why } = offeredOn(report);

	const choice = (action: Action) => (
		<Choice
			action={action}
			isOff={isSending || (unanswered && unanswered.action !== action)}
			key={action}
			note={
				action === "restrict" && acts.restrictedUntil !== undefined
					? runningUntil(acts.restrictedUntil)
					: undefined
			}
			onAsk={() => {
				setAsked({ action, time: (asked?.time ?? 0) + 1 });
				setIsAsking(true);
			}}
		/>
	);

	return (
		<Section title="Decide">
			<p className="text-ink-muted">One choice closes this report.</p>
			{acts.person === "here" ? (
				<div>
					<p className="text-ink">{strikesOf(report)}</p>
					<p className="type-small text-ink-muted">
						Each restriction is a strike. Lifted ones don't count.
					</p>
				</div>
			) : null}
			<div className="flex flex-col gap-5">
				{actions.map(choice)}
				{why ? <p>{why}</p> : null}
				{canBan ? (
					<div className="mt-3 border-line border-t-2 pt-6">
						{choice("ban")}
					</div>
				) : null}
			</div>
			{asked ? (
				<DecideDialog
					action={asked.action}
					isOpen={isAsking}
					isSending={isSending}
					key={asked.time}
					onAct={(terms) =>
						send({
							action: asked.action,
							reportId,
							// As the dialog has just said it.
							restrictsToo: restrictsToo(asked.action, report),
							...terms,
						})
					}
					onOpenChange={setIsAsking}
					report={report}
					sent={unanswered?.action === asked.action ? unanswered : undefined}
				/>
			) : null}
		</Section>
	);
}

function Choice({
	action,
	isOff,
	note,
	onAsk,
}: {
	action: Action;
	isOff: boolean | undefined;
	note: string | undefined;
	onAsk: () => void;
}) {
	const { act, isDestructive, what } = DECISIONS[action];
	return (
		<div className="flex flex-col items-start gap-2">
			<Button
				aria-describedby={`what-${action}`}
				disabled={isOff}
				focusableWhenDisabled
				onClick={onAsk}
				variant={isDestructive ? "destructive" : "outline"}
			>
				{act}
			</Button>
			<p className="type-small text-ink-muted" id={`what-${action}`}>
				{[what, note].filter(Boolean).join(" ")}
			</p>
		</div>
	);
}
