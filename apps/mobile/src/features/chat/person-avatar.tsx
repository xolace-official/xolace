import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Avatar } from "@/components/shared/avatar";
import { Icon } from "@/components/shared/icon";
import { Image } from "@/components/shared/styled";
import { useTokenColor } from "@/lib/use-token-color";
import { usePhoto } from "./use-photo";

/** A seeker's name in chat, which stands for nobody: "Camper" and four characters. */
const CAMPER_TAG = /^Camper [A-Z0-9]{2}([A-Z0-9]{2})$/;

const NOBODY = { android: "person", ios: "person.fill" } as const;
const NOBODY_SIZE = 0.5;

/** Who a chat is with: a Xolacer's photo or initial, the end of a camper's tag, or nobody now. */
export function PersonAvatar({
	deleted = false,
	name,
	photoUrl,
	size,
}: {
	/** Their account is. */
	deleted?: boolean;
	name: string;
	photoUrl?: string;
	size: number;
}) {
	const from = useTokenColor("connect-art-violet-from");
	const to = useTokenColor("connect-art-violet-to");
	const muted = useTokenColor("muted");
	const { onError, onLoad, shown } = usePhoto(photoUrl);
	const [, tag] = CAMPER_TAG.exec(name) ?? [];
	const square = { height: size, width: size };
	if (deleted) {
		return (
			<View
				className="items-center justify-center rounded-full bg-surface-secondary"
				style={square}
			>
				<Icon color={muted} name={NOBODY} size={size * NOBODY_SIZE} />
			</View>
		);
	}
	if (shown) {
		return (
			<Image
				className="rounded-full bg-surface-secondary"
				contentFit="cover"
				onError={onError}
				onLoad={onLoad}
				source={shown}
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
			// Whole, when it is an emoji: `charAt` would give half of one.
			initial={(Array.from(name.trim())[0] ?? "").toLocaleUpperCase()}
			size={size}
		/>
	);
}
