"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { Route } from "next";
import { useState } from "react";
import { EmptyState } from "@/features/flux/empty-state";
import { canChange, type StaffKit } from "../all/kits-model";
import { KitHeader } from "../kit-header";
import { Reading } from "../queue/reading";
import { toEntry } from "./entry-args";
import { EntryForm } from "./entry-form";
import { draftOf } from "./entry-model";

/** `/kits/[id]/new-version`: a change to a partner or team kit (#1246). */
export function NewVersionScreen({ id }: { id: string }) {
	const { isAuthenticated } = useConvexAuth();
	const kit = useQuery(
		api.admin.kits.get,
		isAuthenticated ? { kitId: id } : "skip"
	);
	return (
		<>
			<KitHeader
				from={{
					href: `/kits/${id}` as Route,
					label: kit?.versions[0]?.name ?? "A kit",
				}}
				title="New version"
			/>
			{kit === undefined ? <Reading>Reading the kit…</Reading> : null}
			{kit && canChange(kit) ? <NewVersion kit={kit} /> : null}
			{kit === null || (kit && !canChange(kit)) ? <CantChange /> : null}
		</>
	);
}

function NewVersion({ kit }: { kit: StaffKit }) {
	const enterVersion = useMutation(api.admin.kitEntry.enterVersion);
	// Kept from when it opened: the server refuses it if another version came since.
	const [start] = useState(() => draftOf(kit));
	return start ? (
		<EntryForm
			fixed
			initial={start.draft}
			onSend={(draft) =>
				enterVersion({ ...toEntry(draft), from: start.from, kitId: kit.id })
			}
		/>
	) : (
		<CantChange />
	);
}

const CantChange = () => (
	<EmptyState
		description="Only a team or partner kit that wasn't taken off the shelf can be changed here."
		pose="curious"
		title="Nothing to change here"
	/>
);
