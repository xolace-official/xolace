"use client";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@xolace/ui/components/alert-dialog";

import { type BackfillRun, countOf, formatEstimate } from "./backfill-model";

/**
 * Asks before a run starts: its size and estimated cost, and that starting
 * spends real money. Nothing is spent until staff confirm.
 */
export function StartDialog({
	open,
	onOpenChange,
	onStart,
	run,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onStart: () => void;
	run: BackfillRun;
}) {
	return (
		<AlertDialog onOpenChange={onOpenChange} open={open}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Start this backfill?</AlertDialogTitle>
					<AlertDialogDescription>
						It reads {countOf(run.sessions, "session")} for{" "}
						{countOf(run.users, "user")} in about {countOf(run.calls, "call")}{" "}
						to the model, estimated at{" "}
						<strong>{formatEstimate(run.estimate.dollars)}</strong>. This spends
						real money on Haiku and embedding calls, which show as Backfill on
						the memory cost screen. You can pause it at any time.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Not now</AlertDialogCancel>
					<AlertDialogAction onClick={onStart}>
						Start and spend
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
