import { Badge } from "@xolace/ui/components/badge";
import { cn } from "@xolace/ui/lib/utils";
import { formatDateTime } from "@/features/credits/format";
import { type Message, ROLE_LABEL } from "./report-model";

/** What someone wrote, as plain text: an address in it can't be opened from here. */
export const Words = ({ children }: { children: string }) => (
	<p className="wrap-anywhere whitespace-pre-wrap text-ink" dir="auto">
		{children}
	</p>
);

const CutShort = () => (
	<p className="type-small text-ink-muted">
		Cut short: it was too long to keep whole
	</p>
);

/** One message as the snapshot has it, with all that had happened to it by then. */
export function MessageCopy({ message }: { message: Message }) {
	const { by, deletedAt, editedAt, hiddenAt, isReported, revisions, text } =
		message;
	return (
		<li
			className={cn(
				"flex flex-col gap-2 rounded-lg border-2 border-line p-4",
				isReported && "border-coral bg-coral-soft"
			)}
		>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<strong className="wrap-anywhere text-ink">
					<bdi>{by.name}</bdi> · {ROLE_LABEL[by.role]}
				</strong>
				<time
					className="type-small text-ink-muted"
					dateTime={new Date(message.sentAt).toISOString()}
				>
					{formatDateTime(message.sentAt)}
				</time>
				{isReported ? <Badge variant="coral">Reported</Badge> : null}
			</div>
			{text === "" ? (
				<p className="text-ink-muted">Its words were no longer kept.</p>
			) : (
				<Words>{text}</Words>
			)}
			{message.isCut ? <CutShort /> : null}
			<ul className="type-small flex flex-col text-ink-muted empty:hidden">
				{editedAt === undefined ? null : (
					<li>Edited {formatDateTime(editedAt)}</li>
				)}
				{deletedAt === undefined ? null : (
					<li>Deleted {formatDateTime(deletedAt)}</li>
				)}
				{hiddenAt === undefined ? null : (
					<li>Removed by Xolace {formatDateTime(hiddenAt)}</li>
				)}
			</ul>
			{revisions.length > 0 ? (
				<div className="flex flex-col gap-2 border-line border-l-2 pl-4">
					<p className="type-small text-ink-muted">Earlier words</p>
					<ul className="flex flex-col gap-3">
						{revisions.map((earlier) => (
							<li key={`${earlier.removedAt}-${earlier.reason}`}>
								<time
									className="type-small text-ink-muted"
									dateTime={new Date(earlier.removedAt).toISOString()}
								>
									Until {formatDateTime(earlier.removedAt)}
								</time>
								<Words>{earlier.text}</Words>
								{earlier.isCut ? <CutShort /> : null}
							</li>
						))}
					</ul>
				</div>
			) : null}
			{message.isMissingRevisions ? (
				<p className="type-small text-ink-muted">Older versions weren't kept</p>
			) : null}
		</li>
	);
}
