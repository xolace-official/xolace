import { View } from "react-native";
import type { EmptyScene } from "@/components/shared/empty-art";
import { EmptyState } from "@/components/shared/empty-state";
import { COPY } from "../copy";

export interface EmptyNote {
	art: EmptyScene;
	body: string;
	browse?: () => void;
	title: string;
}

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
				art={empty.art}
				body={empty.body}
				className="py-8"
				title={empty.title}
			/>
		</View>
	);
}
