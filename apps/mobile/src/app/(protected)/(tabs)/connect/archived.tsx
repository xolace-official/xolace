import { ArchivedData as ChatsData } from "@/features/chat/list/archived-data";
import { ArchivedScreen as ChatsScreen } from "@/features/chat/list/archived-screen";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { ArchivedData } from "@/features/connect/archived/archived-data";
import { ArchivedScreen } from "@/features/connect/archived/archived-screen";

export default function ArchivedRoute() {
	return CHAT_V1_MOUNTED ? (
		<ChatsData>
			<ChatsScreen />
		</ChatsData>
	) : (
		<ArchivedData>
			<ArchivedScreen />
		</ArchivedData>
	);
}
