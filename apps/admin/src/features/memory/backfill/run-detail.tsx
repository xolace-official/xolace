"use client";

import { api } from "@xolace/backend/api";
import {
	Alert,
	AlertDescription,
	AlertTitle,
} from "@xolace/ui/components/alert";
import { Badge } from "@xolace/ui/components/badge";
import { Button } from "@xolace/ui/components/button";
import { Spinner } from "@xolace/ui/components/spinner";
import { useMutation } from "convex/react";
import {
	OctagonAlertIcon,
	PauseIcon,
	PlayIcon,
	SkipForwardIcon,
} from "lucide-react";
import { useState } from "react";

import { formatDateTime } from "@/features/credits/format";

import {
	allowedActions,
	type BackfillRun,
	countOf,
	isCounting,
	isEmpty,
	periodLabel,
	type Refusal,
	refusalOf,
	STATE_LABEL,
	STATE_NOTE,
	STATE_TONE,
	scopeLabel,
} from "./backfill-model";
import { RefusalAlert } from "./refusal-alert";
import { RunFacts } from "./run-facts";
import { StartDialog } from "./start-dialog";

/**
 * One run, live: its state, size, progress and estimate, and the buttons
 * that apply to its state. Others show disabled. Mount it keyed by the run
 * so a refusal never carries over to another run.
 */
export function RunDetail({ run }: { run: BackfillRun }) {
	const start = useMutation(api.admin.memoryBackfill.startBackfill);
	const pause = useMutation(api.admin.memoryBackfill.pauseBackfill);
	const resume = useMutation(api.admin.memoryBackfill.resumeBackfill);
	const [busy, setBusy] = useState(false);
	const [confirming, setConfirming] = useState(false);
	const [refusal, setRefusal] = useState<Refusal | null>(null);
	const can = allowedActions(run);
	const { backfillId } = run;

	async function act(action: () => Promise<null>) {
		setBusy(true);
		setRefusal(null);
		try {
			await action();
		} catch (error) {
			setRefusal(refusalOf(error));
		}
		setBusy(false);
	}

	return (
		<section aria-label="Run" className="flex flex-col gap-5">
			<div className="flex flex-wrap items-center gap-3">
				<Badge variant={STATE_TONE[run.state]}>{STATE_LABEL[run.state]}</Badge>
				<span className="type-body text-ink-muted">
					{scopeLabel(run)} · {periodLabel(run)} · planned{" "}
					{formatDateTime(run.createdAt)}
				</span>
			</div>
			<p className="type-body text-ink">{STATE_NOTE[run.state]}</p>

			{isCounting(run.state) ? (
				<p
					aria-live="polite"
					className="type-body flex items-center gap-2 text-ink-muted"
				>
					<Spinner />
					{run.state === "finding"
						? "Still finding users. Their sessions are counted next, then the estimate shows."
						: `Still counting: ${countOf(run.users, "user")} and ${countOf(run.sessions, "session")} so far. The estimate shows when it's done.`}
				</p>
			) : (
				<RunFacts run={run} />
			)}

			{isEmpty(run) ? (
				<p className="type-body text-ink-muted">
					Nothing to read: every session it found already has its memory, or
					these users have personal memory off. There's nothing to start.
				</p>
			) : null}

			{run.state === "stalled" ? <Stalled lastError={run.lastError} /> : null}

			<div className="flex flex-wrap gap-3">
				<Button
					disabled={!can.start || busy}
					onClick={() => setConfirming(true)}
				>
					<PlayIcon />
					Start…
				</Button>
				<Button
					disabled={!can.pause || busy}
					onClick={() => act(() => pause({ backfillId }))}
					variant="outline"
				>
					<PauseIcon />
					Pause
				</Button>
				<Button
					disabled={!can.resume || busy}
					onClick={() => act(() => resume({ backfillId }))}
					variant="outline"
				>
					<PlayIcon />
					Resume
				</Button>
				{can.skipUser ? (
					<Button
						disabled={busy}
						onClick={() => act(() => resume({ backfillId, skipUser: true }))}
						variant="outline"
					>
						<SkipForwardIcon />
						Skip the failing user and resume
					</Button>
				) : null}
			</div>

			{refusal ? (
				<RefusalAlert refusal={refusal} title="The backend refused" />
			) : null}

			<StartDialog
				onOpenChange={setConfirming}
				onStart={async () => {
					setConfirming(false);
					await act(() => start({ backfillId }));
				}}
				open={confirming}
				run={run}
			/>
		</section>
	);
}

function Stalled({ lastError }: { lastError?: string }) {
	return (
		<Alert variant="coral">
			<OctagonAlertIcon />
			<AlertTitle>A step failed after its retries</AlertTitle>
			<AlertDescription>
				{lastError ? <p className="font-mono text-sm">{lastError}</p> : null}
				<p>
					Resume tries the same user again; that's right when the error looks
					passing (a timeout, a rate limit). If it fails the same way again,
					skip the failing user: the run leaves out the one user it's stuck on
					and goes on with the rest. Their older sessions stay as they are,
					without the backfill.
				</p>
			</AlertDescription>
		</Alert>
	);
}
