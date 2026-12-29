import { Button } from "@xolace/ui/components/button";
import { formatDateTime } from "@/features/credits/format";
import { Section } from "@/features/credits/section";
import { useMinuteNow } from "@/features/credits/use-minute-now";
import { EmptyState } from "@/features/flux/empty-state";
import { Reading } from "@/features/kits/queue/reading";
import { MessageCopy, Words } from "./message-copy";
import { PageCopy } from "./page-copy";
import {
	type Copy,
	type Evidence,
	type Report,
	wasCopyDeleted,
} from "./report-model";

const LOGGED =
	"Later changes aren't shown. Each time you open this page is logged with your name.";

/** What was said, as it was when it was reported, and what the reporter wrote. */
export function EvidenceSection({
	evidence,
	onRetry,
	report,
}: {
	evidence: Evidence | "failed" | undefined;
	onRetry: () => void;
	report: Report;
}) {
	const now = useMinuteNow();
	if (evidence === undefined) {
		return <Reading>Opening the report…</Reading>;
	}
	if (evidence === "failed") {
		return (
			<EmptyState
				action={<Button onClick={onRetry}>Try again</Button>}
				description="Check your connection and try again."
				pose="curious"
				title="Couldn't open the copy"
			/>
		);
	}
	const { copies, hasOlder, otherText } = evidence;
	const [first] = copies;
	const single = copies.length === 1 ? first : undefined;
	// Nobody can send that reason without words.
	const wasTextDeleted = !otherText && report.reason === "something_else";
	return (
		<div className="flex min-w-0 flex-col gap-8">
			{otherText ? (
				<Section title="What they wrote">
					<Words>{otherText}</Words>
				</Section>
			) : null}
			{wasTextDeleted ? (
				<Section title="What they wrote">
					<p>Deleted 30 days after this report was closed.</p>
				</Section>
			) : null}
			{first?.page ? (
				<PageCopy frozenAt={first.frozenAt} page={first.page} />
			) : null}
			<Section title="What was said">
				<p className="text-ink-muted">
					{single
						? `A copy from ${formatDateTime(single.frozenAt)}, when it was reported. `
						: null}
					{LOGGED}
				</p>
				{hasOlder ? (
					<p className="text-ink-muted">Only the newest copies are here.</p>
				) : null}
				{first ? null : (
					<p>
						{wasCopyDeleted(report, now)
							? "The copy was deleted 30 days after this was closed."
							: "No copy was kept with this report."}
					</p>
				)}
				{copies.map((copy, index) => (
					<div className="flex flex-col gap-3" key={copy.frozenAt}>
						{single ? null : (
							<h3 className="type-h4 text-ink">
								Copy {index + 1} of {copies.length}, from{" "}
								{formatDateTime(copy.frozenAt)}
							</h3>
						)}
						<Messages items={copy.items} />
					</div>
				))}
			</Section>
		</div>
	);
}

const Messages = ({ items }: Pick<Copy, "items">) =>
	items.length === 0 ? (
		<p>Nothing had been said yet.</p>
	) : (
		<ol className="flex flex-col gap-3">
			{items.map((message) => (
				<MessageCopy key={message.seq} message={message} />
			))}
		</ol>
	);
