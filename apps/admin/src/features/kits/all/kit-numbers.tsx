import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { formatDateTime } from "@/features/credits/format";
import { type StaffKit, shownNumbers } from "./kits-model";

const COUNTS = [
	["added", "Added it"],
	["answered", "Answered a check-in about it"],
	["helped", "Said something in it helped"],
	["notHelped", "Said something in it didn't help"],
	["heavier", "Felt worse after something in it"],
	["remixed", "Made their own from it"],
] as const;

/**
 * A kit's raw numbers (#1254), its maker never counted. What its maker sees is
 * apart: that, and nothing above it, is what a partner may be told.
 */
export function KitNumbers({ stats }: Pick<StaffKit, "stats">) {
	const { heavierItems, shown } = stats;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Numbers</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				<dl className="flex flex-col gap-1">
					{COUNTS.map(([key, label]) => (
						<div className="flex justify-between gap-4" key={key}>
							<dt>{label}</dt>
							<dd className="tabular-nums">{stats[key]}</dd>
						</div>
					))}
				</dl>
				{heavierItems.length > 0 ? (
					<div className="flex flex-col gap-1">
						<h3 className="type-small text-ink-muted">Felt worse after</h3>
						<ul className="flex flex-col gap-1">
							{heavierItems.map(({ item, itemKey, people }) => (
								<li className="flex justify-between gap-4" key={itemKey}>
									<span>{item ?? "An item you can't read"}</span>
									<span className="tabular-nums">{people}</span>
								</li>
							))}
						</ul>
					</div>
				) : null}
				<div className="flex flex-col gap-1">
					<h3 className="type-small text-ink-muted">
						What its maker sees, and all a partner may be told
					</h3>
					{shownNumbers(shown).map((line) => (
						<p key={line}>{line}</p>
					))}
					{shown ? (
						<p className="type-small text-ink-muted">
							As of {formatDateTime(shown.asOf)}
						</p>
					) : null}
				</div>
				<p className="type-small text-ink-muted">
					People, each counted once. Someone who answered more than once can be
					in more than one row, and someone who removed it and added it again
					may count twice.
				</p>
			</CardContent>
		</Card>
	);
}
