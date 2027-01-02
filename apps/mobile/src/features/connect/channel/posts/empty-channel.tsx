import { View } from "react-native";
import { EmptyState } from "@/components/shared/empty-state";
import { CHANNEL } from "../copy";

export function EmptyChannel() {
	return (
		<View className="flex-1 justify-center">
			<EmptyState
				art="bell"
				body={CHANNEL.empty.body}
				title={CHANNEL.empty.title}
			/>
		</View>
	);
}
