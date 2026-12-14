import { View } from "react-native";
import { ToolSheetView } from "@/features/coming-back/tool-sheet/tool-sheet";
import { ToolSheetProvider } from "@/features/coming-back/tool-sheet/tool-sheet-data";
import type { NextStep } from "@/features/coming-back/use-next-step";

const noop = () => undefined;

/** The tool's sheet on fixtures, drawn at the bottom of the page as it opens. */
export function FixtureToolSheet({ next }: { next: NonNullable<NextStep> }) {
	return (
		<View className="flex-1 justify-end bg-scrim">
			<View className="overflow-hidden rounded-t-[40px] bg-surface">
				<ToolSheetProvider
					value={{
						actions: { notNow: noop, start: noop },
						state: { loading: false, starting: false, tool: next.tool },
					}}
				>
					<ToolSheetView />
				</ToolSheetProvider>
			</View>
		</View>
	);
}
