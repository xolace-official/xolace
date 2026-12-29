import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { ThreadData as ChatThreadData } from "@/features/chat/thread/thread-data";
import { ThreadScreen as ChatThreadScreen } from "@/features/chat/thread/thread-screen";
import { ThreadData } from "@/features/connect/thread/thread-data";
import { ThreadScreen } from "@/features/connect/thread/thread-screen";
import { concernParams } from "@/features/feedback/feedback-model";
import { useFeedbackContext } from "@/features/feedback/use-feedback-context";
import { useLaunchRevealed } from "@/features/launch/launch-store";

export default function ChatThreadRoute() {
	const { conversationId, reopened } = useLocalSearchParams<{
		conversationId: string;
		/** It was open in their saved chats (`useReopen`). */
		reopened?: string;
	}>();
	const covered = !useLaunchRevealed();
	return CHAT_V1_MOUNTED ? (
		<ChatThreadData
			conversationId={conversationId}
			covered={covered}
			key={conversationId}
			reopened={reopened !== undefined}
		>
			<ChatThreadScreen />
		</ChatThreadData>
	) : (
		<StreamThread conversationId={conversationId} />
	);
}

function StreamThread({ conversationId }: { conversationId: string }) {
	const router = useRouter();
	const pathname = usePathname();
	const feedbackContext = useFeedbackContext();
	return (
		<ThreadData
			conversationId={conversationId}
			feedbackContext={feedbackContext}
			reportTo={(subject) =>
				router.push({
					params: concernParams(subject, pathname),
					pathname: "/feedback",
				})
			}
		>
			<ThreadScreen />
		</ThreadData>
	);
}
