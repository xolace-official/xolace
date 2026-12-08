import { ActivityIndicator, View } from "react-native";
import { ROW } from "@/components/settings-kit/settings-layout";
import { Loading } from "@/components/shared/loading";

/** A card row's placeholder while its data hasn't arrived: never a zero or a lock. */
export function LoadingRow() {
	return (
		<Loading className="px-4 py-3">
			<View className={ROW}>
				<ActivityIndicator colorClassName="accent-foreground" />
			</View>
		</Loading>
	);
}
