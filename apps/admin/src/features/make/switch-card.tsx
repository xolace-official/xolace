"use client";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@xolace/ui/components/alert-dialog";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { Switch } from "@xolace/ui/components/switch";
import { useState } from "react";

import { ChangedLine } from "./changed-line";
import { type MakeSettings, statusLine } from "./make-model";

const CONFIRM = {
	off: {
		action: "Pause Make",
		body: "No one can start a piece until Make is back on, and the composer says it's paused for now. Pieces already waiting or being made still finish and are charged.",
		title: "Pause Make for everyone?",
	},
	on: {
		action: "Turn on",
		body: "Makers can start pieces again, within the monthly ceiling.",
		title: "Turn Make back on?",
	},
} as const;

/** The switch that pauses Make for everyone. Asks first, either way. */
export function SwitchCard({
	settings,
	busy,
	onSet,
}: {
	settings: MakeSettings;
	busy: boolean;
	onSet: (on: boolean) => void;
}) {
	// The switch shows the stored value until the dialog is confirmed.
	const [confirming, setConfirming] = useState<boolean | null>(null);
	const copy = CONFIRM[confirming ? "on" : "off"];
	return (
		<Card>
			<CardHeader>
				<CardTitle>Make</CardTitle>
				<CardDescription>{statusLine(settings)}</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-3">
				<div className="flex items-center gap-3">
					<Switch
						aria-label="Make pieces"
						checked={settings.make.on}
						disabled={busy}
						id="make-on"
						onCheckedChange={(next) => setConfirming(next)}
					/>
					<label className="type-body text-ink" htmlFor="make-on">
						{settings.make.on ? "Make is on" : "Make is off"}
					</label>
				</div>
				<ChangedLine fallback="On by default" setting={settings.make} />
			</CardContent>
			<AlertDialog
				onOpenChange={(open) => {
					if (!open) {
						setConfirming(null);
					}
				}}
				open={confirming !== null}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>{copy.title}</AlertDialogTitle>
						<AlertDialogDescription>{copy.body}</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								const on = confirming === true;
								setConfirming(null);
								onSet(on);
							}}
							variant={confirming ? "default" : "destructive"}
						>
							{copy.action}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</Card>
	);
}
