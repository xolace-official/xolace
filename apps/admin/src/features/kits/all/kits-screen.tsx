"use client";

import { api } from "@xolace/backend/api";
import { buttonVariants } from "@xolace/ui/components/button";
import { Checkbox } from "@xolace/ui/components/checkbox";
import { Input } from "@xolace/ui/components/input";
import { Label } from "@xolace/ui/components/label";
import { useConvexAuth, useQuery } from "convex/react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";
import {
	PageHeader,
	PageHeaderActions,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { Reading } from "../queue/reading";
import { makerLine } from "../shelf-model";
import { kitsMatching, stateLabel } from "./kits-model";

/** `/kits`: every kit anyone but its maker has had or was sent (#1244). */
export function KitsScreen() {
	const { isAuthenticated } = useConvexAuth();
	const result = useQuery(api.admin.kits.list, isAuthenticated ? {} : "skip");
	const [typed, setTyped] = useState("");
	const [pausedOnly, setPausedOnly] = useState(false);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Kits</PageHeaderTitle>
					<PageHeaderActions>
						<Link className={buttonVariants()} href="/kits/new">
							New kit
						</Link>
					</PageHeaderActions>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Every kit that was shared by link, sent for review or put on the
					shelf, newest first. A kit its maker never shared is theirs alone, so
					it isn't here. New kit enters one for the team or a partner.
				</PageHeaderDescription>
			</PageHeader>

			{result === undefined ? (
				<Reading>Reading the kits…</Reading>
			) : (
				<div className="flex flex-col gap-4">
					<div className="flex flex-wrap items-center gap-4">
						<Input
							aria-label="Find a kit"
							className="md:w-80"
							onChange={(event) => setTyped(event.target.value)}
							placeholder="Kit or maker"
							type="search"
							value={typed}
						/>
						<Label>
							<Checkbox checked={pausedOnly} onCheckedChange={setPausedOnly} />
							Paused makers
						</Label>
					</div>
					<ListTable
						empty={
							typed || pausedOnly
								? "No kit matches."
								: "Nobody has shared a kit yet."
						}
						head={["Kit", "Maker", "Where", "Made"]}
						rows={kitsMatching(result.kits, typed, pausedOnly).map((kit) => ({
							cells: [
								<Link
									className="text-ink underline-offset-4 hover:underline"
									href={`/kits/${kit.id}` as Route}
									key="kit"
								>
									{kit.name}
								</Link>,
								makerLine(kit),
								stateLabel(kit.state),
								formatDateTime(kit.createdAt),
							],
							key: kit.id,
						}))}
					/>
					{result.complete ? null : (
						<p className="type-small text-ink-muted">
							Only the newest kits show: there are more than this list reads.
						</p>
					)}
				</div>
			)}
		</>
	);
}
