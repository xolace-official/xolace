import { ChatListData } from "@/features/chat/list/chat-list-data";
import { ChatListScreen } from "@/features/chat/list/chat-list-screen";
import { useSavedPlace } from "@/features/chat/saved/place";

const LIST = {};

export default function SavedChatsRoute() {
	useSavedPlace(LIST);
	return (
		<ChatListData saved>
			<ChatListScreen />
		</ChatListData>
	);
}
