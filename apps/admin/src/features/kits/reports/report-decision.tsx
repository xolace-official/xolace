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
import { isEntered, itemsOf } from "../all/kits-model";
import { REASONS } from "../queue/review-model";
import {
	NO_WHY,
	type Why,
	WhyFields,
	whyArgs,
	whyComplete,
} from "../queue/why-fields";
import { TakedownDialog } from "../takedown-dialog";
import type { OpenCase } from "./report-model";

/**
 * Dismiss, or uphold with a reason its maker reads, by delisting the kit or, for
 * what's banned, taking it or an item of it down (#1248). Whoever reported it hears
 * only that someone looked.
 */
export function ReportDecision({ open }: { open: OpenCase }) {
	const dismiss = useMutation(api.admin.kitReports.dismiss);
	const uphold = useMutation(api.admin.kitReports.uphold);
	const [why, setWhy] = useState<Why>(NO_WHY);
	const [saving, setSaving] = useState(false);
	const { id: caseId, kitId, maker, own, shelf, version } = open;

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
					Take down is for suicide or self-harm, eating disorders, child safety
					and illegal content only. This is logged with your name.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<FieldGroup>
					<WhyFields
						disabled={saving}
						entered={isEntered({ maker })}
						label="Reason, if you uphold it"
						onChange={setWhy}
						reasons={REASONS}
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
											...whyArgs(why),
										}),
									"delisted"
								)
							}
							variant="outline"
						>
							<PackageXIcon />
							Uphold and delist
						</Button>
						<TakedownDialog
							caseId={caseId}
							entered={isEntered({ maker })}
							items={itemsOf([version])}
							kitId={kitId}
							name={version.name}
						/>
					</div>
				</FieldGroup>
			</CardContent>
		</Card>
	);
}
