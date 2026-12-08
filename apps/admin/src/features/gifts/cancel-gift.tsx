"use client";

import { api } from "@xolace/backend/api";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@xolace/ui/components/alert-dialog";
import { Button } from "@xolace/ui/components/button";
import { useMutation } from "convex/react";
import { BanIcon } from "lucide-react";

import { runAction } from "@/features/content/run-action";

import type { AdminGift } from "./gift-table";

/** Cancels a gift; `true` once it landed. */
export type OnCancelGift = (gift: AdminGift) => Promise<boolean>;

/** Cancels a gift from the admin app, with a toast either way. */
export function useCancelGift(): OnCancelGift {
	const cancel = useMutation(api.admin.gifts.cancel);
	return (gift) =>
		runAction(
			() => cancel({ giftId: gift._id }),
			`Cancelled gift ${gift.code}`
		);
}

/** Cancels an unclaimed gift (#1034) once staff confirm; says it isn't a refund. */
export function CancelGift({
	gift,
	onCancel,
}: {
	gift: AdminGift;
	onCancel: OnCancelGift;
}) {
	return (
		<AlertDialog>
			<AlertDialogTrigger render={<Button size="sm" variant="outline" />}>
				<BanIcon />
				Cancel
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Cancel gift {gift.code}?</AlertDialogTitle>
					<AlertDialogDescription>
						Its code stops working: whoever tries it is told the gift was
						cancelled. This doesn't refund the giver. No money or credits move;
						a refund is the store's to give. It can't be undone.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep it</AlertDialogCancel>
					<AlertDialogAction
						onClick={() => onCancel(gift)}
						variant="destructive"
					>
						<BanIcon />
						Cancel gift
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
