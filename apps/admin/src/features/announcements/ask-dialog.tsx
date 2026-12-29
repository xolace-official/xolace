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
import type { ReactNode } from "react";

/** What is asked once more before it is done. */
export interface Question {
	/** On the button that does it. */
	act: string;
	/** A line break starts a new line. */
	description: string;
	title: string;
}

export function AskDialog({
	canAct = true,
	cancel = "Keep editing",
	children,
	destructive = false,
	onAct,
	onOpenChange,
	open,
	question,
}: {
	/** False until what is asked for below the question is there. */
	canAct?: boolean;
	cancel?: string;
	children?: ReactNode;
	destructive?: boolean;
	onAct: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	question: Question;
}) {
	return (
		<AlertDialog onOpenChange={onOpenChange} open={open}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{question.title}</AlertDialogTitle>
					<AlertDialogDescription className="whitespace-pre-line">
						{question.description}
					</AlertDialogDescription>
				</AlertDialogHeader>
				{children}
				<AlertDialogFooter>
					<AlertDialogCancel>{cancel}</AlertDialogCancel>
					<AlertDialogAction
						disabled={!canAct}
						onClick={onAct}
						variant={destructive ? "destructive" : undefined}
					>
						{question.act}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
