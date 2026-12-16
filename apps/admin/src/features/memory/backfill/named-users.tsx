import { MEMORY_BACKFILL_MAX_NAMED_USERS } from "@xolace/backend/shared";
import {
	Alert,
	AlertDescription,
	AlertTitle,
} from "@xolace/ui/components/alert";
import { Checkbox } from "@xolace/ui/components/checkbox";
import {
	Field,
	FieldDescription,
	FieldLabel,
} from "@xolace/ui/components/field";
import { Textarea } from "@xolace/ui/components/textarea";
import { UserXIcon } from "lucide-react";

import { countOf } from "./backfill-model";

const MAX = MEMORY_BACKFILL_MAX_NAMED_USERS;
const FULL_HISTORY =
	"Full history: all their sessions, not just the last 90 days";

/** The plan form's named-users part: the pasted ids and full history. */
export function NamedUsers({
	count,
	disabled,
	fullHistory,
	idsText,
	onFullHistory,
	onIdsText,
	overLimit,
}: {
	count: number;
	disabled: boolean;
	fullHistory: boolean;
	idsText: string;
	onFullHistory: (on: boolean) => void;
	onIdsText: (text: string) => void;
	overLimit: boolean;
}) {
	return (
		<>
			<Field data-invalid={overLimit || undefined}>
				<FieldLabel htmlFor="backfill-ids">Clerk user ids</FieldLabel>
				<Textarea
					aria-invalid={overLimit || undefined}
					className="font-mono"
					disabled={disabled}
					id="backfill-ids"
					onChange={(event) => onIdsText(event.target.value)}
					placeholder={"user_2abc…\nuser_2def…"}
					rows={5}
					value={idsText}
				/>
				<FieldDescription>
					<strong>{countOf(count, "id")}</strong>{" "}
					{overLimit
						? `is too many: one plan takes at most ${MAX}. Split them into several plans.`
						: `(up to ${MAX}). Paste one a line, or split them by commas or spaces; repeats count once.`}
				</FieldDescription>
			</Field>
			<Field orientation="horizontal">
				<Checkbox
					aria-label={FULL_HISTORY}
					checked={fullHistory}
					disabled={disabled}
					id="backfill-full-history"
					onCheckedChange={(checked) => onFullHistory(checked)}
				/>
				<FieldLabel htmlFor="backfill-full-history">{FULL_HISTORY}</FieldLabel>
			</Field>
		</>
	);
}

/** The ids a plan found no one for: it went ahead without them. */
export function UnknownIds({ ids }: { ids: string[] }) {
	return (
		<Alert variant="sky">
			<UserXIcon />
			<AlertTitle>
				No user found for {countOf(ids.length, "id")}, so the plan leaves{" "}
				{ids.length === 1 ? "it" : "them"} out
			</AlertTitle>
			<AlertDescription>
				<ul className="font-mono text-sm">
					{ids.map((id) => (
						<li key={id}>{id}</li>
					))}
				</ul>
			</AlertDescription>
		</Alert>
	);
}
