import { View } from "react-native";
import { Avatar } from "@/components/shared/avatar";
import { Image } from "@/components/shared/styled";
import { useTokenColor } from "@/lib/use-token-color";

const SIZE = 54;

/** Whose thread this is: their photo, or their initial. */
export function Face({ name, photoUrl }: { name: string; photoUrl?: string }) {
	const from = useTokenColor("connect-art-violet-from");
	const to = useTokenColor("connect-art-violet-to");
	return (
		<View
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
		>
			{photoUrl ? (
				<Image
					className="rounded-full bg-surface-secondary"
					contentFit="cover"
					source={photoUrl}
					style={{ height: SIZE, width: SIZE }}
				/>
			) : (
				<Avatar
					art={[from, to]}
					initial={name.trim().charAt(0).toLocaleUpperCase()}
					size={SIZE}
				/>
			)}
		</View>
	);
}
