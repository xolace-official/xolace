"use client";

import { KIT_SHELF_LIMITS } from "@xolace/backend/shared";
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
import type { Shelf } from "./shelf-model";

/** The title and line of Explore's kits section. The season's rail goes by the title too. */
export function SectionCard({
	section,
	onSave,
}: {
	section: Shelf["section"];
	onSave: (section: { line: string; title: string }) => Promise<boolean>;
}) {
	// Kept apart from the saved words, so another admin's save drops no typing.
	const [typed, setTyped] = useState<{ line?: string; title?: string }>({});
	const title = typed.title ?? section?.title ?? "";
	const line = typed.line ?? section?.line ?? "";
	const [saving, setSaving] = useState(false);
	const next = { line: line.trim(), title: title.trim() };
	const changed = next.line !== section?.line || next.title !== section?.title;
	const ready = next.line !== "" && next.title !== "" && changed && !saving;

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!ready) {
			return;
		}
		setSaving(true);
		if (await onSave(next)) {
			setTyped({});
		}
		setSaving(false);
	}

	return (
		<Card>
			<CardHeader>
				<CardTitle>Explore's section</CardTitle>
				<CardDescription>
					What people read above the kits on Explore. It shows once it has a
					title and a kit is on the shelf.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<form noValidate onSubmit={submit}>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="section-title">Title</FieldLabel>
							<Input
								disabled={saving}
								id="section-title"
								maxLength={KIT_SHELF_LIMITS.titleMaxChars}
								onChange={(event) =>
									setTyped({ ...typed, title: event.target.value })
								}
								placeholder="Kits for exam season"
								value={title}
							/>
							<FieldDescription>
								The season's pick goes by it on the shelf too.
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor="section-line">Line</FieldLabel>
							<Input
								disabled={saving}
								id="section-line"
								maxLength={KIT_SHELF_LIMITS.lineMaxChars}
								onChange={(event) =>
									setTyped({ ...typed, line: event.target.value })
								}
								placeholder="What helps, from people who've been there"
								value={line}
							/>
						</Field>
						<div className="flex flex-wrap items-center gap-4">
							<Button disabled={!ready} type="submit">
								{saving ? "Saving…" : "Save section"}
							</Button>
							<ChangedLine
								fallback="Hidden"
								setting={{
									updatedAt: section?.change.at,
									updatedBy: section?.change.by,
								}}
							/>
						</div>
					</FieldGroup>
				</form>
			</CardContent>
		</Card>
	);
}
