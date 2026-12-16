"use client";

import { api } from "@xolace/backend/api";
import { Spinner } from "@xolace/ui/components/spinner";
import { useMutation } from "convex/react";
import { runAction } from "@/features/content/run-action";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { MinimumCard } from "./minimum-card";
import { useAppVersionSettings } from "./use-app-version";

const STORES = [
	{ name: "App Store", platform: "ios", title: "iOS" },
	{ name: "Google Play", platform: "android", title: "Android" },
] as const;

/**
 * `/app-version`: the minimum supported app version per store. An app below
 * it shows "Update to continue" and nothing else, on its next launch.
 */
export function AppVersionScreen() {
	const settings = useAppVersionSettings();
	const setMinimum = useMutation(api.admin.appVersion.setMinimum);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>App version</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					The oldest app each store's users may keep using. Anyone below it sees
					"Update to continue" with a button to the store, and crisis lines,
					until they update. Raise it once a release is live in that store,
					usually every fifth version (1.20, 1.25…).
				</PageHeaderDescription>
			</PageHeader>

			{settings === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the minimum versions…
				</div>
			) : (
				<div className="grid max-w-3xl gap-8">
					{STORES.map((store) => (
						<MinimumCard
							// A new saved value resets the field to it.
							key={`${store.platform}:${settings[store.platform].minimum}`}
							onSave={(minimum) =>
								runAction(
									() => setMinimum({ minimum, platform: store.platform }),
									minimum === null
										? `${store.title} has no minimum version`
										: `${store.title} needs ${minimum} or later`
								)
							}
							setting={settings[store.platform]}
							store={store}
						/>
					))}
				</div>
			)}
		</>
	);
}
