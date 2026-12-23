import { useLocalSearchParams } from "expo-router";
import { ReportData } from "@/features/kits/report/report-data";
import { reportSurface } from "@/features/kits/report/report-model";
import { ReportScreen } from "@/features/kits/report/report-screen";

/** The sheet that reports a kit, from the shelf, its page or a copy (#1247). */
export default function ReportKitRoute() {
	const { kitId, shareId, surface } = useLocalSearchParams<{
		kitId?: string;
		shareId?: string;
		surface?: string;
	}>();
	return (
		<ReportData kit={{ kitId, shareId }} surface={reportSurface(surface)}>
			<ReportScreen />
		</ReportData>
	);
}
