import { Progress } from "@xolace/ui/components/progress";
import Link from "next/link";

import { formatMonth, formatTalkMinutes } from "./format";
import { KindTable } from "./kind-table";
import { MadeTable } from "./made-table";
import { Section } from "./section";
import {
	FAILURE_KINDS,
	FAILURE_LABEL,
	type PieceUsage,
	REFUSAL_KINDS,
	REFUSAL_LABEL,
} from "./types";

const COUNT = new Intl.NumberFormat("en-US");
const PERCENT = 100;

/**
 * Piece usage for the last 30 UTC days (#1004): the month against the
 * ceiling, pieces made per day by tier with their estimated cost, then
 * failures and refusals by kind, apart from the cost. Counts only, never
 * a piece's words.
 */
export function PieceUsageView({ usage }: { usage: PieceUsage }) {
	return (
		<div className="flex flex-col gap-8">
			<MonthCard month={usage.month} />
			<Section title="Pieces made">
				<MadeTable rows={usage.days} />
			</Section>
			<Section title="Failures">
				<KindTable
					empty="No pieces failed in the last 30 days."
					kinds={FAILURE_KINDS}
					labels={FAILURE_LABEL}
					rows={usage.failures}
				/>
				<p className="type-small text-ink-muted">
					Nothing is charged for a failed piece: its credits go back whole.
				</p>
			</Section>
			<Section title="Refusals">
				<KindTable
					empty="No words were turned away in the last 30 days."
					kinds={REFUSAL_KINDS}
					labels={REFUSAL_LABEL}
					rows={usage.refusals}
				/>
				<p className="type-small text-ink-muted">
					Counts only. Xolace keeps no record of the words or who sent them.
				</p>
			</Section>
		</div>
	);
}

function MonthCard({ month }: { month: PieceUsage["month"] }) {
	const share = month.minutes / month.ceilingMinutes;
	const percent = Math.floor(share * PERCENT);
	return (
		<div className="lip depth-md flex flex-col gap-3 rounded-lg border-2 border-line bg-surface px-5 py-4">
			<span className="type-eyebrow text-ink-muted">
				{formatMonth(month.month)} so far (UTC)
			</span>
			<span className="type-body-lg font-semibold text-ink">
				{formatTalkMinutes(month.minutes)} of{" "}
				{COUNT.format(month.ceilingMinutes)} minutes ({percent}%)
			</span>
			<Progress
				aria-label="Month to date against the ceiling"
				value={Math.min(PERCENT, share * PERCENT)}
			/>
			<span className="type-small text-ink-muted">
				Minutes of pieces made or still being made this month, against the
				monthly ceiling. The ElevenLabs plan has{" "}
				{COUNT.format(month.planMinutes)}. Change the ceiling on{" "}
				<Link className="underline" href="/make">
					Make
				</Link>
				.
			</span>
		</div>
	);
}
