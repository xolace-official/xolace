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
	/** By hand over a pause the delistings gave. */
	keep: {
		button: "Keep them paused",
		confirm: "Keep the pause",
		done: "Paused until an admin lifts it",
		title: "Keep this maker paused?",
		what: "Their delistings paused them, so dismissing a report behind one can lift it. Kept, the pause is yours: it stays until an admin lifts it.",
	},
	lift: {
		button: "Lift the pause",
		confirm: "Lift it",
		done: "Pause lifted",
		title: "Lift this maker's pause?",
		what: "They can send kits for review again. Delistings before now no longer count toward a pause.",
	},
	pause: {
		button: "Pause submissions",
		confirm: "Pause them",
		done: "Submissions paused",
		title: "Pause this maker's submissions?",
		what: "They can't send kits for the shelf until an admin lifts it, and are told so. Their kits stay where they are, and they can still share by link.",
	},
} as const;

/** Pauses the maker behind a kit by hand, keeps a pause the rules gave, or lifts one, whatever it was for (#1248). */
export function MakerPause({ kit }: { kit: StaffKit }) {
	const pause = useMutation(api.admin.kitTakedowns.pause);
	const lift = useMutation(api.admin.kitTakedowns.lift);
	const { id: kitId, maker, own } = kit;
	if (!maker.profileId || own) {
		return null;
	}
	if (!maker.paused) {
		return <Change copy={COPY.pause} run={() => pause({ kitId })} />;
	}
	return (
		<div className="flex flex-wrap gap-2">
			{maker.pausedFor ? (
				<Change copy={COPY.keep} run={() => pause({ kitId })} />
			) : null}
			<Change copy={COPY.lift} run={() => lift({ kitId })} />
		</div>
	);
}

function Change({
	copy: { button, confirm, done, title, what },
	run,
}: {
	copy: (typeof COPY)[keyof typeof COPY];
	run: () => Promise<unknown>;
}) {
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
					<AlertDialogAction onClick={() => runAction(run, done)}>
						{confirm}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
