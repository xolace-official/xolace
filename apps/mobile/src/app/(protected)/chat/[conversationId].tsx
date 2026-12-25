import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { ThreadData as ChatThreadData } from "@/features/chat/thread/thread-data";
import { ThreadScreen as ChatThreadScreen } from "@/features/chat/thread/thread-screen";
import { ThreadData } from "@/features/connect/thread/thread-data";
import { ThreadScreen } from "@/features/connect/thread/thread-screen";
import { concernParams } from "@/features/feedback/feedback-model";
import { useFeedbackContext } from "@/features/feedback/use-feedback-context";

export default function ChatThreadRoute() {
	const { conversationId } = useLocalSearchParams<{ conversationId: string }>();
	return CHAT_V1_MOUNTED ? (
		<ChatThreadData conversationId={conversationId} key={conversationId}>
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
