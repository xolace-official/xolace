import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { Decided } from "./decided";
import type { OpenReview } from "./review-model";

/** What an appeal is about (#1245): the maker's note, then the decision they ask to look at again. */
export function AppealCard({
	first,
	note,
}: {
	first: NonNullable<OpenReview["first"]>;
	note?: string;
}) {
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Appeal</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-5">
				{note ? (
					<div>
						<p className="type-eyebrow text-ink-muted">Its maker wrote</p>
						<p className="whitespace-pre-wrap">“{note}”</p>
					</div>
				) : null}
				<div className="flex flex-col gap-1.5">
					<p className="type-eyebrow text-ink-muted">The first decision</p>
					<Decided review={first} />
				</div>
			</CardContent>
		</Card>
	);
}
