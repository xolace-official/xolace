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
import { useMutation } from "convex/react";
import { runAction } from "@/features/content/run-action";
import type { StaffKit } from "./kits-model";

/** Takes a team or partner kit off the shelf, or out of the queue (#1246). */
export function WithdrawDialog({ kit, name }: { kit: StaffKit; name: string }) {
	const withdraw = useMutation(api.admin.kitEntry.withdraw);
	return (
		<AlertDialog>
			<AlertDialogTrigger render={<Button variant="outline" />}>
				Withdraw
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Withdraw “{name}”?</AlertDialogTitle>
					<AlertDialogDescription>
						{kit.shelf === "listed"
							? "It leaves the shelf and its link stops opening. People who added it keep their copy, which then says it's by a former maker. To list it again, enter a new version for review."
							: "It leaves the queue without a decision. To send it again, enter a new version."}{" "}
						This is logged with your name.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep it</AlertDialogCancel>
					<AlertDialogAction
						onClick={() =>
							runAction(
								() => withdraw({ kitId: kit.id }),
								`“${name}” withdrawn`
							)
						}
						variant="destructive"
					>
						Withdraw it
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
