import { View } from "react-native";
import { Icon } from "@/components/shared/icon";
import { KIND_ICON } from "@/components/support-kit/support-kit-model";
import { useTokenColor } from "@/lib/use-token-color";
import type { MakeItem } from "../make-model";

export function KindIcon({ item }: { item: Pick<MakeItem, "kind"> }) {
	const ink = useTokenColor("accent-ink");
	return (
		<View className="h-8 w-8 items-center justify-center rounded-full bg-accent-wash">
			<Icon color={ink} name={KIND_ICON[item.kind]} size={15} />
		</View>
	);
}
