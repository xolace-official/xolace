"use client";

import { KIT_TAKEDOWN_REASONS, KIT_WATCH } from "@xolace/backend/shared";
import { Badge } from "@xolace/ui/components/badge";
import { formatDateTime } from "@/features/credits/format";
import { formatDate } from "@/features/library/types";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { stateLabel } from "../all/kits-model";
import { betweenLabel, MOMENT_LABEL } from "./watch-model";
import { WatchSection } from "./watch-section";

const itemName = (item: string | undefined) => item ?? "An item you can't read";

/** `/kits/watch`: what's flagged for the team to look at (#1255). */
export function WatchScreen() {
	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Watch</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					What's worth a look, for the team to decide on. Being here changes
					nothing: no kit is hidden and no offer stops because of a flag.
				</PageHeaderDescription>
			</PageHeader>

			<WatchSection
				about={`Someone was in crisis in the same session as a stress experiment, or within ${KIT_WATCH.crisisWithinHours} hours of one. A week's are shown once it has ended (Sunday, UTC), so this is never the place to find someone who needs help now: Escalations is. It never says who, and the times are kept rough so nobody can work it out: please don't match these to Escalations.`}
				cellsOf={(row) => [
					itemName(row.item),
					MOMENT_LABEL[row.moment],
					<span className="flex flex-wrap items-center gap-2" key="between">
						<span>{betweenLabel(row)}</span>
						{row.crisisFirst ? (
							<Badge variant="coral">Offered after a crisis</Badge>
						) : null}
					</span>,
					row.cases,
					`Week of ${formatDate(row.week)}`,
				]}
				head={["Item", "Offered", "Crisis", "Times", "Flagged"]}
				kind="crisis"
				title="A crisis near an offer"
			/>
			<WatchSection
				about="An admin delisted a kit that was on the shelf, or took it or an item of it down, for something banned for everyone."
				cellsOf={(row) => [
					KIT_TAKEDOWN_REASONS[row.reason],
					stateLabel(row.shelf),
					formatDateTime(row.at),
				]}
				head={["Why", "Now", "Found"]}
				kind="banned"
				title="Banned content on the shelf"
			/>
			<WatchSection
				about="A report of a kit on the shelf that an admin agreed with."
				cellsOf={(row) => [stateLabel(row.shelf), formatDateTime(row.at)]}
				head={["Now", "Upheld"]}
				hrefOf={({ caseId }) => `/kits/reports/${caseId}`}
				kind="report"
				title="Reports upheld"
			/>
			<WatchSection
				about={`${KIT_WATCH.heavierPeople} or more people said they felt worse after the same item.`}
				cellsOf={(row) => [
					itemName(row.item),
					row.people,
					stateLabel(row.shelf),
					formatDate(row.day),
				]}
				head={["Item", "People", "Now", "Flagged"]}
				kind="heavier"
				title="Felt worse after"
			/>
		</>
	);
}
