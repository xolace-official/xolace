import { useLocalSearchParams } from "expo-router";
import { useSavedPlace } from "@/features/chat/saved/place";
import { ThreadData } from "@/features/chat/thread/thread-data";
import { ThreadScreen } from "@/features/chat/thread/thread-screen";

export default function SavedChatRoute() {
	const { conversationId } = useLocalSearchParams<{ conversationId: string }>();
	useSavedPlace({ conversationId });
	return (
		<ThreadData
			conversationId={conversationId}
			covered={false}
			key={conversationId}
			saved
		>
			<ThreadScreen />
		</ThreadData>
	);
}
