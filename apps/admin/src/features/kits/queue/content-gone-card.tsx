"use client";

import { KIT_REVIEW } from "@xolace/backend/shared";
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
import { Textarea } from "@xolace/ui/components/textarea";
import { CheckIcon, PackageXIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";
import type { Decision } from "./review-model";

/**
 * A kit on the shelf that opens something that's gone (#1245). Its words were
 * approved already, so there are no steps to go through: it's fine without that
 * item, its maker changes it, or it comes off the shelf until they do (#1247).
 * The server gives the reason.
 */
export function ContentGoneCard({
	entered,
	onDecide,
}: {
	entered: boolean;
	onDecide: (decision: Decision) => Promise<boolean>;
}) {
	const [note, setNote] = useState("");
	const [saving, setSaving] = useState(false);

	async function decide(outcome: Decision["outcome"]) {
		setSaving(true);
		await onDecide({ note: note.trim() || undefined, outcome });
		setSaving(false);
	}

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Something in it is gone</CardTitle>
				<CardDescription>
					Nobody sent this: an item marked here opens something that isn't on
					Xolace any more. The kit stays on the shelf, with that item shown as
					unavailable, unless nothing in it opens.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="gone-note">
							{entered ? "Note to the team" : "Note to the maker"}
						</FieldLabel>
						<Textarea
							disabled={saving}
							id="gone-note"
							maxLength={KIT_REVIEW.noteMaxChars}
							onChange={(event) => setNote(event.target.value)}
							placeholder="What could go in its place"
							value={note}
						/>
						<FieldDescription>
							{entered
								? "Optional. It shows on the kit's page here; nobody is notified."
								: "Optional. They read it unless you keep the kit as it is."}
						</FieldDescription>
					</Field>
					<div className="flex flex-wrap gap-3">
						<Button disabled={saving} onClick={() => decide("approved")}>
							<CheckIcon />
							Keep it as it is
						</Button>
						<Button
							disabled={saving}
							onClick={() => decide("changes_asked")}
							variant="outline"
						>
							<Undo2Icon />
							Ask for changes
						</Button>
						<Button
							disabled={saving}
							onClick={() => decide("rejected")}
							variant="outline"
						>
							<PackageXIcon />
							Delist until it's fixed
						</Button>
					</div>
				</FieldGroup>
			</CardContent>
		</Card>
	);
}
