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

const COPY = {
	lift: {
		button: "Lift the pause",
		done: "Pause lifted",
		title: "Lift this maker's pause?",
		what: "They can send kits for review again. Delistings before now no longer count toward a pause.",
	},
	pause: {
		button: "Pause submissions",
		done: "Submissions paused",
		title: "Pause this maker's submissions?",
		what: "They can't send kits for the shelf until an admin lifts it, and are told so. Their kits stay where they are, and they can still share by link.",
	},
} as const;

/** Pauses the maker behind a kit by hand, or lifts a pause, whatever it was for (#1248). */
export function MakerPause({ kit }: { kit: StaffKit }) {
	const pause = useMutation(api.admin.kitTakedowns.pause);
	const lift = useMutation(api.admin.kitTakedowns.lift);
	const { maker, own } = kit;
	if (!maker.profileId || own) {
		return null;
	}
	const change = maker.paused ? lift : pause;
	const { button, done, title, what } = COPY[maker.paused ? "lift" : "pause"];
	return (
		<AlertDialog>
			<AlertDialogTrigger render={<Button size="sm" variant="outline" />}>
				{button}
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>
						{what} This is logged with your name.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction
						onClick={() => runAction(() => change({ kitId: kit.id }), done)}
					>
						{maker.paused ? "Lift it" : "Pause them"}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
