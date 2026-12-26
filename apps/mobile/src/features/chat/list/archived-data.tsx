import { createContext, type ReactNode, use } from "react";
import { useArchived } from "./use-archived";

export type ArchivedScreenData = ReturnType<typeof useArchived>;

const Context = createContext<ArchivedScreenData | null>(null);

export function ArchivedProvider({
	value,
	children,
}: {
	value: ArchivedScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ArchivedData({ children }: { children: ReactNode }) {
	return <ArchivedProvider value={useArchived()}>{children}</ArchivedProvider>;
}

export function useArchivedScreen(): ArchivedScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useArchivedScreen outside ArchivedData");
	}
	return value;
}
