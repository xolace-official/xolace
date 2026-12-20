import { View } from "react-native";
import { Icon } from "@/components/shared/icon";
import {
	KIND_ICON,
	knownKind,
} from "@/components/support-kit/support-kit-model";
import { useTokenColor } from "@/lib/use-token-color";

/** A kit's item kinds as small icons, in the maker's order. */
export function KindStrip({ kinds }: { kinds: readonly string[] }) {
	const muted = useTokenColor("muted");
	return (
		<View className="flex-row gap-1.5">
			{kinds.map((kind, n) => (
				<Icon
					color={muted}
					// biome-ignore lint/suspicious/noArrayIndexKey: kinds repeat; the order is the identity.
					key={n}
					name={KIND_ICON[knownKind(kind)]}
					size={13}
				/>
			))}
		</View>
	);
}
