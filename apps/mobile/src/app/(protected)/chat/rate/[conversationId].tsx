import { useLocalSearchParams } from "expo-router";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { RatingData } from "@/features/chat/rating/rating-data";
import { RatingScreen } from "@/features/chat/rating/rating-screen";
import { ReturnTo } from "@/lib/return-to";

export default function RateChatRoute() {
	const { by, conversationId } = useLocalSearchParams<{
		by?: string;
		conversationId: string;
	}>();
	return CHAT_V1_MOUNTED ? (
		<RatingData
			conversationId={conversationId}
			key={conversationId}
			roseItself={by === "itself"}
		>
			<RatingScreen />
		</RatingData>
	) : (
		<ReturnTo href="/connect" />
	);
}
