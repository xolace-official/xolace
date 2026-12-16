"use client";

import { isAppVersion } from "@xolace/backend/shared";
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
import { Button } from "@xolace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@xolace/ui/components/field";
import { Input } from "@xolace/ui/components/input";
import { type FormEvent, useState } from "react";
import { ChangedLine } from "@/features/make/changed-line";
import type { AppVersionSettings } from "./use-app-version";

type Setting = AppVersionSettings["ios"];

/**
 * One store's minimum: what holds now, and a form to set or clear it. Both
 * ask first, since a minimum blocks everyone below it on their next launch.
 * `onSave` resolves true once the change landed.
 */
export function MinimumCard({
	store,
	setting,
	onSave,
}: {
	store: { name: string; platform: "ios" | "android"; title: string };
	setting: Setting;
	onSave: (minimum: string | null) => Promise<boolean>;
}) {
	const [text, setText] = useState(setting.minimum ?? "");
	const [pending, setPending] = useState(false);
	// What the dialog is about to save: a version, or null to clear it.
	const [confirming, setConfirming] = useState<string | null | undefined>();
	const typed = text.trim();
	const valid = isAppVersion(typed);
	const inputId = `minimum-${store.platform}`;

	function submit(event: FormEvent) {
		event.preventDefault();
		if (valid && typed !== setting.minimum && !pending) {
			setConfirming(typed);
		}
	}

	async function save(minimum: string | null) {
		setConfirming(undefined);
		setPending(true);
		await onSave(minimum);
		setPending(false);
	}

	return (
		<Card>
			<CardHeader>
				<CardTitle>{store.title}</CardTitle>
				<CardDescription>
					{setting.minimum === null
						? `No minimum: every ${store.name} version can open the app.`
						: `${store.name} users below ${setting.minimum} must update to continue.`}
				</CardDescription>
			</CardHeader>
			<CardContent>
				<form noValidate onSubmit={submit}>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor={inputId}>Minimum version</FieldLabel>
							<Input
								disabled={pending}
								id={inputId}
								inputMode="decimal"
								onChange={(event) => setText(event.target.value)}
								placeholder="1.20.0"
								value={text}
							/>
							<FieldDescription>
								{typed === "" || valid
									? `Set it only once this version is live on ${store.name}. An app checks on launch.`
									: "Numbers and dots, like 1.20.0."}
							</FieldDescription>
						</Field>
						<div className="flex flex-wrap items-center gap-4">
							<Button
								disabled={!valid || typed === setting.minimum || pending}
								type="submit"
							>
								{pending ? "Saving…" : "Save minimum"}
							</Button>
							{setting.minimum === null ? null : (
								<Button
									disabled={pending}
									onClick={() => setConfirming(null)}
									type="button"
									variant="outline"
								>
									Clear
								</Button>
							)}
							<ChangedLine fallback="No minimum" setting={setting} />
						</div>
					</FieldGroup>
				</form>
			</CardContent>
			<AlertDialog
				onOpenChange={(open) => {
					if (!open) {
						setConfirming(undefined);
					}
				}}
				open={confirming !== undefined}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{confirming === null
								? `Clear the ${store.title} minimum?`
								: `Require ${store.title} ${confirming} or later?`}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{confirming === null
								? "Every version can open the app again on its next launch."
								: `Anyone on an older ${store.title} app can't use Xolace until they update from ${store.name}. Check ${confirming} is live there first.`}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => save(confirming ?? null)}
							variant={confirming === null ? "default" : "destructive"}
						>
							{confirming === null ? "Clear minimum" : "Require update"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</Card>
	);
}
