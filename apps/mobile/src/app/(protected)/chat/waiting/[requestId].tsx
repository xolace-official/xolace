import { useLocalSearchParams } from "expo-router";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { WaitingData } from "@/features/chat/waiting/waiting-data";
import { WaitingScreen } from "@/features/chat/waiting/waiting-screen";
import { ReturnTo } from "@/lib/return-to";

export default function WaitingRoute() {
	const { requestId } = useLocalSearchParams<{ requestId: string }>();
	return CHAT_V1_MOUNTED ? (
		<WaitingData key={requestId} requestId={requestId}>
			<WaitingScreen />
		</WaitingData>
	) : (
		<ReturnTo href="/connect" />
	);
}
