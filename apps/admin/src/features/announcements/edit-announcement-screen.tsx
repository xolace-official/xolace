"use client";

import { api } from "@xolace/backend/api";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useQuery } from "convex/react";
import { hourOf, useMinuteNow } from "@/features/credits/use-minute-now";
import { EmptyState } from "@/features/flux/empty-state";
import { KitHeader } from "@/features/kits/kit-header";
import { DeleteSection } from "./delete-section";
import { EarlierVersions } from "./earlier-versions";
import { EditForm } from "./edit-form";
import { ReactionCounts } from "./reaction-counts";
import { useLastRead } from "./use-last-read";

/**
 * `/announcements/<id>`: changes what one says, shows what it said before and what people reacted
 * with, and deletes it (#1321).
 */
export function EditAnnouncementScreen({ itemId }: { itemId: string }) {
	const { isAuthenticated } = useConvexAuth();
	// Asked again each hour, so that no earlier version outstays its 30 days on a page left open.
	const now = hourOf(useMinuteNow());
	const { current, last } = useLastRead(
		useQuery(
			api.admin.announcements.get,
			isAuthenticated ? { itemId, now } : "skip"
		)
	);
	return (
		<>
			<KitHeader
				from={{ href: "/announcements", label: "Announcements" }}
				title="Edit announcement"
			/>
			{current === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the announcement…
				</div>
			) : null}
			{current === null && !last ? <NotHere /> : null}
			{last ? (
				<div className="flex flex-col gap-12">
					<EditForm
						current={current ?? null}
						start={last}
						whenGone={<NotHere />}
					/>
					{current ? (
						<>
							<ReactionCounts reactions={current.reactions} />
							<EarlierVersions versions={current.earlier} />
							<DeleteSection itemId={current.itemId} />
						</>
					) : null}
				</div>
			) : null}
		</>
	);
}

const NotHere = () => (
	<EmptyState
		description="It was deleted, or the address is wrong."
		pose="curious"
		title="This announcement isn't here"
	/>
);
