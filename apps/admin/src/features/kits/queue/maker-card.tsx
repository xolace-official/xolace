"use client";

import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { useHourNow } from "@/features/shell/use-hour-now";
import { isEntered } from "../all/kits-model";
import { makerLine, type ShelfKit } from "../shelf-model";
import { type StaffMaker, standingLine } from "./review-model";

/** Who made a kit, the credit it would show, and how they stand. */
export function MakerCard({
	children,
	credit,
	maker,
}: {
	/** What an admin can do about them here. */
	children?: ReactNode;
	credit: ShelfKit["credit"];
	maker: StaffMaker;
}) {
	const { profileId } = maker;
	const now = useHourNow();
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Maker</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-2">
				<p>{makerLine({ credit, makerType: maker.type })}</p>
				<p className="text-ink-muted">
					{isEntered({ maker })
						? "Entered by an admin: there's no account behind it"
						: standingLine(maker, now)}
				</p>
				{maker.paused ? (
					<div>
						<Badge variant="coral">
							{maker.pausedFor
								? "Paused from submitting, by the delistings"
								: "Paused from submitting"}
						</Badge>
					</div>
				) : null}
				{profileId ? (
					<Link
						className="break-all font-mono text-ink underline-offset-4 hover:underline"
						href={`/credits?user=${encodeURIComponent(profileId)}` as Route}
					>
						{profileId}
					</Link>
				) : null}
				{children ? <div>{children}</div> : null}
			</CardContent>
		</Card>
	);
}
