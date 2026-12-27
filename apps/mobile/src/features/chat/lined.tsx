import { createContext, type ReactNode, use } from "react";
import { StyleSheet, View } from "react-native";
import { cn } from "@/lib/cn";

/** The round thing at the start of a row: a face, or a notice's icon. */
export const LEAD = 52;

/** The row is swiped off its place: it has no hairline then. */
export const Lifted = createContext(false);

/** A row's text column. The hairline under the row starts here, clear of the lead. */
export function Lined({ children }: { children: ReactNode }) {
	const lifted = use(Lifted);
	return (
		<View
			className={cn(
				"min-w-0 flex-1 justify-center gap-0.5 self-stretch py-2.5 pr-4",
				lifted ? "border-transparent" : "border-separator"
			)}
			style={{ borderBottomWidth: StyleSheet.hairlineWidth }}
		>
			{children}
		</View>
	);
}
