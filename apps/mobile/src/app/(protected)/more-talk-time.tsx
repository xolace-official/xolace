import { MoreTalkTimeSheet } from "@/features/talk/sheets/more-talk-time-sheet";
import { TalkSheetsData } from "@/features/talk/talk-sheets-data";

export default function MoreTalkTimeRoute() {
	return (
		<TalkSheetsData>
			<MoreTalkTimeSheet />
		</TalkSheetsData>
	);
}
