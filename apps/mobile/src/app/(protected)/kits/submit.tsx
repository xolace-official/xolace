import { useLocalSearchParams } from "expo-router";
import { SubmitData } from "@/features/kits/submit/submit-data";
import { SubmitScreen } from "@/features/kits/submit/submit-screen";

/** Putting a kit of theirs on the shelf (#1244). */
export default function SubmitKitRoute() {
	const { kitId } = useLocalSearchParams<{ kitId?: string }>();
	return (
		<SubmitData kitId={kitId ?? ""}>
			<SubmitScreen />
		</SubmitData>
	);
}
