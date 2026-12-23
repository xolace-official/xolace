import {
	CircleCheckIcon,
	ClockAlertIcon,
	HourglassIcon,
	InboxIcon,
} from "lucide-react";
import { StatCard } from "@/features/dashboard/stat-card";
import { formatAge } from "@/features/feedback/labels";
import type { Workload } from "./review-model";

/** How the reviewing is going: what waits, since when, and who decided what. */
export function WorkloadStrip({
	now,
	workload,
}: {
	now: number;
	workload: Workload;
}) {
	const { decided, oldestAt, overdue, waiting } = workload;
	return (
		<section aria-label="Workload" className="flex flex-col gap-3">
			<div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
				<StatCard icon={<InboxIcon />} label="Waiting" value={waiting} />
				<StatCard
					icon={<HourglassIcon />}
					label="Oldest waiting"
					tone="ember"
					value={oldestAt === undefined ? "—" : formatAge(oldestAt, now)}
				/>
				<StatCard
					icon={<ClockAlertIcon />}
					label="Overdue"
					tone={overdue > 0 ? "coral" : "mint"}
					value={overdue}
				/>
				<StatCard
					icon={<CircleCheckIcon />}
					label="Decided this week"
					tone="mint"
					value={decided.reduce((sum, { count }) => sum + count, 0)}
				/>
			</div>
			{decided.length > 0 ? (
				<ul
					aria-label="Decided this week, by admin"
					className="type-small flex flex-wrap gap-x-6 gap-y-1 text-ink-muted"
				>
					{decided.map(({ admin, count }) => (
						<li key={admin}>
							<code>{admin}</code>: {count}
						</li>
					))}
				</ul>
			) : null}
		</section>
	);
}
