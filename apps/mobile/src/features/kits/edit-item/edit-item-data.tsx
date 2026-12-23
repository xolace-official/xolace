import { createContext, type ReactNode, use } from "react";
import type { EditedWords, EditItemState } from "./edit-item-model";
import { useEditItem } from "./use-edit-item";

export interface EditItemScreenData {
	actions: { cancel: () => void; save: (words: EditedWords) => void };
	state: EditItemState;
}

const Context = createContext<EditItemScreenData | null>(null);

export function EditItemProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: EditItemScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function EditItemData({
	children,
	itemKey,
	kitId,
}: {
	children: ReactNode;
	itemKey: string;
	kitId: string;
}) {
	return (
		<EditItemProvider value={useEditItem({ itemKey, kitId })}>
			{children}
		</EditItemProvider>
	);
}

export function useEditItemScreen(): EditItemScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useEditItemScreen outside EditItemData");
	}
	return value;
}
