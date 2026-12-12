import {
	Alert,
	AlertDescription,
	AlertTitle,
} from "@xolace/ui/components/alert";
import { CircleAlertIcon } from "lucide-react";

import type { Refusal } from "./backfill-model";

/** What the backend refused, in plain words, with its code for engineers. */
export function RefusalAlert({
	refusal,
	title,
}: {
	refusal: Refusal;
	title: string;
}) {
	return (
		<Alert variant="coral">
			<CircleAlertIcon />
			<AlertTitle>{title}</AlertTitle>
			<AlertDescription>
				{refusal.text}
				{refusal.code ? (
					<span className="ml-1 font-mono text-ink-muted text-xs">
						({refusal.code})
					</span>
				) : null}
			</AlertDescription>
		</Alert>
	);
}
