"use client";

import { api } from "@xolace/backend/api";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@xolace/ui/components/alert-dialog";
import { Button } from "@xolace/ui/components/button";
import { FieldGroup } from "@xolace/ui/components/field";
import { useMutation } from "convex/react";
import { useState } from "react";
import { runAction } from "@/features/content/run-action";
import { REASONS } from "../queue/review-model";
import {
	NO_WHY,
	type Why,
	WhyFields,
	whyArgs,
	whyComplete,
} from "../queue/why-fields";
import { TakedownDialog } from "../takedown-dialog";
import { canTakeDown, isEntered, itemsOf, type StaffKit } from "./kits-model";

/**
 * Delist or Relist, whichever the kit is up for, and Take down; a reported one is
 * decided under Reports (#1247, #1248).
 */
export function ShelfActions({ kit, name }: { kit: StaffKit; name: string }) {
	const { delisting } = kit;
	return (
		<>
			{kit.canDelist ? <DelistDialog kit={kit} name={name} /> : null}
			{delisting && !delisting.itemTakenDown && !kit.own ? (
				<RelistDialog kit={kit} name={name} />
			) : null}
			{canTakeDown(kit) ? (
				<TakedownDialog
					entered={isEntered(kit)}
					items={itemsOf(kit.versions)}
					kitId={kit.id}
					name={name}
				/>
			) : null}
		</>
	);
}

function DelistDialog({ kit, name }: { kit: StaffKit; name: string }) {
	const delist = useMutation(api.admin.kitReports.delist);
	const [why, setWhy] = useState<Why>(NO_WHY);
	const entered = isEntered(kit);
	return (
		<AlertDialog>
			<AlertDialogTrigger render={<Button variant="outline" />}>
				Delist
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Delist “{name}”?</AlertDialogTitle>
					<AlertDialogDescription>
						{kit.shelf === "listed"
							? "It leaves the shelf and its link opens nothing until a fixed version is approved, or you relist it."
							: "Its link opens nothing until a fixed version is approved, or you relist it."}{" "}
						People who added it keep their copy. This is logged with your name.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<FieldGroup>
					<WhyFields
						disabled={false}
						entered={entered}
						label="Reason"
						onChange={setWhy}
						reasons={REASONS}
						why={why}
					/>
				</FieldGroup>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep it</AlertDialogCancel>
					<AlertDialogAction
						disabled={!whyComplete(why)}
						onClick={() =>
							runAction(
								() =>
									delist({
										kitId: kit.id,
										...whyArgs(why),
									}),
								`“${name}” delisted`
							)
						}
						variant="destructive"
					>
						Delist it
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

function RelistDialog({ kit, name }: { kit: StaffKit; name: string }) {
	const relist = useMutation(api.admin.kitReports.relist);
	return (
		<AlertDialog>
			<AlertDialogTrigger render={<Button variant="outline" />}>
				Relist
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Relist “{name}”?</AlertDialogTitle>
					<AlertDialogDescription>
						{kit.delisting?.from === "listed"
							? "It goes back on the shelf in its place, as it was, and its link opens again."
							: "Its link opens again, on the version it had."}{" "}
						Anything its maker changed since waits for a review. This is logged
						with your name.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Leave it off</AlertDialogCancel>
					<AlertDialogAction
						onClick={() =>
							runAction(() => relist({ kitId: kit.id }), `“${name}” relisted`)
						}
					>
						Relist it
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
