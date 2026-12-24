"use client";

import { api } from "@xolace/backend/api";
import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { useConvexAuth, useQuery } from "convex/react";
import type { Route } from "next";
import Link from "next/link";
import { makerLine } from "../shelf-model";
import { stateLabel } from "./kits-model";

/**
 * The kits made from this one (#1248), each a link to its own page: what to look
 * at by hand after a takedown, which takes what it finds of it from them. None
 * its maker never shared, as on the Kits list. Nothing shows for a kit nobody
 * made one from, unless not every kit could be looked at: then it says so.
 */
export function KitRemixes({ kitId }: { kitId: string }) {
	const { isAuthenticated } = useConvexAuth();
	const found = useQuery(
		api.admin.kitRemixes.list,
		isAuthenticated ? { kitId } : "skip"
	);
	if (!found || (found.complete && found.remixes.length === 0)) {
		return null;
	}
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Kits made from it</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{found.remixes.length === 0 ? (
					<p className="type-small text-ink-muted">
						None found, but there were too many kits to look at them all: there
						may be some.
					</p>
				) : null}
				<ul className="flex flex-col gap-3">
					{found.remixes.map((remix) => (
						<li className="flex flex-col gap-1" key={remix.id}>
							<div className="flex flex-wrap items-center gap-2">
								<Link
									className="underline underline-offset-4"
									href={`/kits/${remix.id}` as Route}
								>
									{remix.name}
								</Link>
								{remix.carries ? (
									<Badge variant="coral">Has what was taken down</Badge>
								) : null}
							</div>
							<p className="type-small text-ink-muted">
								{stateLabel(remix.state)} · {makerLine(remix)}
								{remix.direct ? null : " · from a kit made from it"}
							</p>
						</li>
					))}
				</ul>
				{found.complete || found.remixes.length === 0 ? null : (
					<p className="type-small text-ink-muted">
						There are more than these: only the newest show.
					</p>
				)}
			</CardContent>
		</Card>
	);
}
