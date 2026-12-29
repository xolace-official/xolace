import { useLocalSearchParams } from "expo-router";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import type { ReportRoute } from "@/features/chat/paths";
import { ReportData } from "@/features/chat/report/report-data";
import { ReportScreen } from "@/features/chat/report/report-screen";
import { ReturnTo } from "@/lib/return-to";

export default function ReportRouteScreen() {
	const about = useLocalSearchParams() as ReportRoute;
	return CHAT_V1_MOUNTED ? (
		<ReportData key={JSON.stringify(about)} route={about}>
			<ReportScreen />
		</ReportData>
	) : (
		<ReturnTo href="/connect" />
	);
}
