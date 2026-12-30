import { createContext, type ReactNode, use } from "react";
import type { PlusStatus } from "@/features/purchases/plus-status";
import type { SheetKind } from "@/features/settings/privacy/copy";
import { useDeleteSheet } from "@/features/settings/privacy/delete/use-delete-sheet";
import type { KitWaiting } from "@/features/settings/privacy/privacy-model";

export interface DeleteSheet {
	actions: {
		confirm: () => void;
		keep: () => void;
	};
	state: {
		/** Xolace took chat off their account, so they can't open one. */
		banned?: boolean;
		kind: SheetKind;
		plus: PlusStatus;
		busy: boolean;
		/** Chat v1 is on, so their chats stay for the people they talked to. */
		chat: boolean;
		deleted: boolean;
		kits: {
			/** The team may have a record of one of theirs, which stays. */
			record: boolean;
			/** One of theirs is with the team: deleting their data closes that. */
			waiting: KitWaiting | null;
		};
	};
}

const DeleteSheetContext = createContext<DeleteSheet | null>(null);

export function DeleteSheetProvider({
	value,
	children,
}: {
	value: DeleteSheet;
	children: ReactNode;
}) {
	return <DeleteSheetContext value={value}>{children}</DeleteSheetContext>;
}

export function DeleteSheetData({
	kind,
	onDataWiped,
	onAccountDeleted,
	children,
}: {
	kind: SheetKind;
	onDataWiped: () => Promise<void>;
	/** What this device kept of the account goes once deletion is asked for. */
	onAccountDeleted: () => void;
	children: ReactNode;
}) {
	return (
		<DeleteSheetProvider
			value={useDeleteSheet(kind, { onAccountDeleted, onDataWiped })}
		>
			{children}
		</DeleteSheetProvider>
	);
}

export function useDeleteSheetScreen(): DeleteSheet {
	const value = use(DeleteSheetContext);
	if (!value) {
		throw new Error(
			"useDeleteSheetScreen needs a DeleteSheetProvider above it"
		);
	}
	return value;
}
