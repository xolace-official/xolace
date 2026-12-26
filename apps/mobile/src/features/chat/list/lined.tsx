import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

/** The round thing at the start of a row: a face, or a notice's icon. */
export const LEAD = 52;

/** A row's text column. The hairline under the row starts here, clear of the lead. */
export function Lined({ children }: { children: ReactNode }) {
	return (
		<View
			className="min-w-0 flex-1 justify-center gap-0.5 self-stretch border-separator py-2.5 pr-4"
			style={{ borderBottomWidth: StyleSheet.hairlineWidth }}
		>
			{children}
		</View>
	);
}
