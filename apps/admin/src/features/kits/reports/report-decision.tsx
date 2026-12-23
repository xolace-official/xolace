"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { FieldGroup } from "@xolace/ui/components/field";
import { useMutation } from "convex/react";
import { CheckIcon, PackageXIcon } from "lucide-react";
import { useState } from "react";
import { runAction } from "@/features/content/run-action";
import { isEntered } from "../all/kits-model";
import { NO_WHY, type Why, WhyFields, whyComplete } from "../queue/why-fields";
import type { OpenCase } from "./report-model";

/**
 * Dismiss, or uphold with a reason its maker reads. Whoever reported it hears
 * only that someone looked.
 */
export function ReportDecision({ open }: { open: OpenCase }) {
	const dismiss = useMutation(api.admin.kitReports.dismiss);
	const uphold = useMutation(api.admin.kitReports.uphold);
	const [why, setWhy] = useState<Why>(NO_WHY);
	const [saving, setSaving] = useState(false);
	const { id: caseId, maker, own, shelf, version } = open;

	async function run(action: () => Promise<unknown>, said: string) {
		setSaving(true);
		await runAction(action, `“${version.name}”: ${said}`);
		setSaving(false);
	}

	if (own) {
		return (
			<Card size="sm">
				<CardHeader>
					<CardTitle>Decision</CardTitle>
					<CardDescription>
						You made or entered this kit, so another admin decides.
					</CardDescription>
				</CardHeader>
			</Card>
		);
	}
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Decision</CardTitle>
				<CardDescription>
					{shelf === "delisted"
						? "The kit is off the shelf now. Dismiss puts it back if a report took it off; uphold keeps it off until a fixed version is approved."
						: "The kit is still up. Dismiss leaves it there; uphold takes it off until a fixed version is approved."}{" "}
					This is logged with your name.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<FieldGroup>
					<WhyFields
						disabled={saving}
						entered={isEntered({ maker })}
						label="Reason, if you uphold it"
						onChange={setWhy}
						why={why}
					/>
					<div className="flex flex-wrap gap-3">
						<Button
							disabled={saving}
							onClick={() => run(() => dismiss({ caseId }), "report dismissed")}
						>
							<CheckIcon />
							Dismiss
						</Button>
						<Button
							disabled={saving || !whyComplete(why)}
							onClick={() =>
								run(
									() =>
										uphold({
											caseId,
											note: why.note.trim() || undefined,
											reason: why.reason ?? undefined,
										}),
									"delisted"
								)
							}
							variant="outline"
						>
							<PackageXIcon />
							Uphold and delist
						</Button>
					</div>
				</FieldGroup>
			</CardContent>
		</Card>
	);
}
