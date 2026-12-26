import { OpenSavedChats } from "@/features/chat/saved/open-saved-chats";
import { CantReachHold } from "@/features/launch/cant-reach-hold";

export default function CantReachRoute() {
	return (
		<CantReachHold>
			<OpenSavedChats />
		</CantReachHold>
	);
}
