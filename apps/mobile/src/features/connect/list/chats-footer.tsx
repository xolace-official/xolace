import { View } from "react-native";
import { EmptyState } from "@/components/shared/empty-state";
import { COPY } from "../copy";

export type EmptyNote = { title: string; body: string; browse?: () => void };

export function ChatsFooter({ empty }: { empty: EmptyNote | null }) {
	if (!empty) {
		return null;
	}
	return (
		<View className="px-4">
			<EmptyState
				action={
					empty.browse
						? { label: COPY.empty.browse, onPress: empty.browse }
						: undefined
				}
				body={empty.body}
				className="py-12"
				face
				title={empty.title}
			/>
		</View>
	);
}
