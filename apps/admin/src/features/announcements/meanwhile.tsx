import {
	Alert,
	AlertDescription,
	AlertTitle,
} from "@xolace/ui/components/alert";
import { Button } from "@xolace/ui/components/button";
import type { Published } from "./edit-form";
import { LinkLines } from "./link-lines";

/** Someone else saved an edit while this one was being written. */
export function ChangedMeanwhile({
	now,
	onKeepMine,
	onUseTheirs,
}: {
	now: Published;
	onKeepMine: () => void;
	onUseTheirs: () => void;
}) {
	return (
		<Alert variant="ember">
			<AlertTitle>Someone else changed this while you were writing</AlertTitle>
			<AlertDescription className="flex flex-col gap-3">
				<p>This is what people see now:</p>
				<div className="flex max-h-60 flex-col gap-1 overflow-y-auto">
					{now.title ? (
						<strong className="wrap-anywhere">{now.title}</strong>
					) : null}
					<p className="wrap-anywhere whitespace-pre-wrap">{now.text}</p>
					<LinkLines links={now.links} text={now.text} />
				</div>
				<div className="flex flex-wrap gap-3">
					<Button onClick={onUseTheirs} type="button" variant="outline">
						Use theirs
					</Button>
					<Button onClick={onKeepMine} type="button" variant="outline">
						Keep mine
					</Button>
				</div>
			</AlertDescription>
		</Alert>
	);
}

/** Someone deleted it while an edit was being written. */
export const DeletedMeanwhile = () => (
	<Alert variant="coral">
		<AlertTitle>This was deleted while you were writing</AlertTitle>
		<AlertDescription>
			Nobody can see it any more, so there is nothing to save. What you wrote is
			still here to copy.
		</AlertDescription>
	</Alert>
);
