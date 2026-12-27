import { useLocalSearchParams } from "expo-router";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { RequestData } from "@/features/chat/requests/request-data";
import { RequestScreen } from "@/features/chat/requests/request-screen";
import { ReturnTo } from "@/lib/return-to";

export default function RequestRoute() {
	const { requestId } = useLocalSearchParams<{ requestId: string }>();
	return CHAT_V1_MOUNTED ? (
		<RequestData key={requestId} requestId={requestId}>
			<RequestScreen />
		</RequestData>
	) : (
		<ReturnTo href="/connect" />
	);
}
