import { ForgetTopicScreen } from "@/features/remember/topic/forget-topic-screen";
import { TopicData } from "@/features/remember/topic/topic-data";

export default function RememberTopicRoute() {
	return (
		<TopicData>
			<ForgetTopicScreen />
		</TopicData>
	);
}
