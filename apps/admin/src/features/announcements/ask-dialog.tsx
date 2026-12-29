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

/** What is asked once more before it is done. */
export interface Question {
	/** On the button that does it. */
	act: string;
	description: string;
	title: string;
}

export function AskDialog({
	cancel = "Keep editing",
	destructive = false,
	onAct,
	onOpenChange,
	open,
	question,
}: {
	cancel?: string;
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
					<AlertDialogDescription>
						{question.description}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>{cancel}</AlertDialogCancel>
					<AlertDialogAction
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
