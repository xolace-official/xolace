import { ForgetTopicData } from "@/features/remember/topic/forget-topic-data";
import { ForgetTopicScreen } from "@/features/remember/topic/forget-topic-screen";

export default function RememberTopicRoute() {
	return (
		<ForgetTopicData>
			<ForgetTopicScreen />
		</ForgetTopicData>
	);
}
