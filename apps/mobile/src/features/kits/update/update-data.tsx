import { createContext, type ReactNode, use } from "react";
import type { KitUpdateState } from "./update-model";
import { useKitUpdate } from "./use-kit-update";

export interface UpdateScreenData {
	actions: {
		/** Closes the sheet: nothing is written, and the badge stays. */
		notNow: () => void;
		/** Takes the maker's words for an item they edited, or keeps theirs. */
		toggleMakers: (itemKey: string) => void;
		update: () => void;
	};
	state: KitUpdateState;
}

const Context = createContext<UpdateScreenData | null>(null);

export function UpdateProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: UpdateScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function UpdateData({
	children,
	installId,
}: {
	children: ReactNode;
	installId: string;
}) {
	return (
		<UpdateProvider value={useKitUpdate(installId)}>{children}</UpdateProvider>
	);
}

export function useUpdateScreen(): UpdateScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useUpdateScreen outside UpdateData");
	}
	return value;
}
