import { ArchivedScreen as ArchivedChats } from "@/features/chat/list/archived-screen";
import { useArchived } from "@/features/chat/list/use-archived";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { ArchivedData } from "@/features/connect/archived/archived-data";
import { ArchivedScreen } from "@/features/connect/archived/archived-screen";

export default function ArchivedRoute() {
	if (CHAT_V1_MOUNTED) {
		return <ArchivedChatsRoute />;
	}
	return (
		<ArchivedData>
			<ArchivedScreen />
		</ArchivedData>
	);
}

const ArchivedChatsRoute = () => <ArchivedChats {...useArchived()} />;
