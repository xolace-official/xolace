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

/** Asked before everyone is told: nothing takes it back yet (#1321). */
export function PublishDialog({
	onOpenChange,
	onPublish,
	open,
}: {
	onOpenChange: (open: boolean) => void;
	onPublish: () => void;
	open: boolean;
}) {
	return (
		<AlertDialog onOpenChange={onOpenChange} open={open}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Publish this to everyone?</AlertDialogTitle>
					<AlertDialogDescription>
						Everyone on Xolace will see it in Connect. You can't change or
						delete it yet. This is logged with your name.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep editing</AlertDialogCancel>
					<AlertDialogAction onClick={onPublish}>
						Publish to everyone
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
