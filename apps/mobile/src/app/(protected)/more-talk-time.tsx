import { useLocalSearchParams } from "expo-router";
import { MoreTalkTimeSheet } from "@/features/talk/sheets/more-talk-time-sheet";
import { TalkSheetsData } from "@/features/talk/talk-sheets-data";

/** Opened for a talk, or with `for=piece` from a piece short of credits (#1002). */
export default function MoreTalkTimeRoute() {
	const params = useLocalSearchParams<{ for?: string }>();
	return (
		<TalkSheetsData for={params.for === "piece" ? "piece" : "talk"}>
			<MoreTalkTimeSheet />
		</TalkSheetsData>
	);
}
