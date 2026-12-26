import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Avatar } from "@/components/shared/avatar";
import { Image } from "@/components/shared/styled";
import { useTokenColor } from "@/lib/use-token-color";

/** A seeker's name in chat, which stands for nobody: "Camper" and four characters. */
const CAMPER_TAG = /^Camper [A-Z0-9]{2}([A-Z0-9]{2})$/;

/** Who a chat is with: a Xolacer's photo or initial, or the end of a camper's tag. */
export function PersonAvatar({
	name,
	photoUrl,
	size,
}: {
	name: string;
	photoUrl?: string;
	size: number;
}) {
	const from = useTokenColor("connect-art-violet-from");
	const to = useTokenColor("connect-art-violet-to");
	/** One that won't load, as when it was never seen before the phone went offline. */
	const [failed, setFailed] = useState<string>();
	const [, tag] = CAMPER_TAG.exec(name) ?? [];
	const square = { height: size, width: size };
	if (photoUrl && photoUrl !== failed) {
		return (
			<Image
				className="rounded-full bg-surface-secondary"
				contentFit="cover"
				onError={() => setFailed(photoUrl)}
				source={photoUrl}
				style={square}
			/>
		);
	}
	if (tag) {
		return (
			<View
				className="items-center justify-center rounded-full bg-surface-secondary"
				style={square}
			>
				<AppText
					color="muted"
					maxFontSizeMultiplier={1}
					variant="callout"
					weight="semibold"
				>
					{tag}
				</AppText>
			</View>
		);
	}
	return (
		<Avatar
			art={[from, to]}
			initial={name.trim().charAt(0).toLocaleUpperCase()}
			size={size}
		/>
	);
}
