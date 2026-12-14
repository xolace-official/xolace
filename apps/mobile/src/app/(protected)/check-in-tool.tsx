import { ToolSheetView } from "@/features/coming-back/tool-sheet/tool-sheet";
import { ToolSheetData } from "@/features/coming-back/tool-sheet/tool-sheet-data";

export default function CheckInToolRoute() {
	return (
		<ToolSheetData>
			<ToolSheetView />
		</ToolSheetData>
	);
}
