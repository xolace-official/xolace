"use client";

import { api } from "@xolace/backend/api";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useState } from "react";

import { runAction } from "@/features/content/run-action";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { CeilingCard } from "./ceiling-card";
import { SwitchCard } from "./switch-card";

/**
 * `/make` (#1003): the switch that pauses Make for everyone, and the
 * monthly ceiling. Generate re-checks both on every tap, so a change
 * applies to the next one.
 */
export function MakeScreen() {
	// Skipped until Convex has the Clerk token (see LibraryProvider).
	const { isAuthenticated } = useConvexAuth();
	const settings = useQuery(
		api.admin.makeSettings.get,
		isAuthenticated ? {} : "skip"
	);
	const setOn = useMutation(api.admin.makeSettings.setOn);
	const setCeiling = useMutation(api.admin.makeSettings.setCeiling);
	const [switching, setSwitching] = useState(false);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Make</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Whether makers can start pieces. While Make is paused, by the switch
					or the ceiling, the composer says it's paused for now: nothing is held
					and no one loses credits.
				</PageHeaderDescription>
			</PageHeader>

			{settings === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading Make's settings…
				</div>
			) : (
				<div className="grid max-w-3xl gap-8">
					<SwitchCard
						busy={switching}
						onSet={async (on) => {
							setSwitching(true);
							await runAction(
								() => setOn({ on }),
								on ? "Make is on" : "Make is paused for everyone"
							);
							setSwitching(false);
						}}
						settings={settings}
					/>
					<CeilingCard
						// A new saved value resets the field to it.
						key={settings.ceiling.minutes}
						onSave={(minutes) =>
							runAction(
								() => setCeiling({ minutes }),
								`The ceiling is ${minutes.toLocaleString("en-US")} minutes`
							)
						}
						settings={settings}
					/>
				</div>
			)}
		</>
	);
}
