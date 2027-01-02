import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PhotoAvatar } from "@/components/shared/photo-avatar";
import { useTokenColor } from "@/lib/use-token-color";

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
	const muted = useTokenColor("muted");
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
	return (
		<PhotoAvatar
			fallback={
				tag ? (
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
				) : undefined
			}
			name={name}
			photoUrl={photoUrl}
			size={size}
		/>
	);
}
