import { View } from "react-native";
import { Avatar } from "@/components/shared/avatar";
import { Image } from "@/components/shared/styled";
import { cn } from "@/lib/cn";
import { useConnectColors } from "../connect-colors";

const PRESENCE_DOT = 0.27;
const MIN_DOT = 11;

const initialOf = (name: string) =>
	name.trim().charAt(0).toLocaleUpperCase() || "?";

export function XolacerAvatar({
	id,
	name,
	photoUrl,
	size = 48,
	online,
	muted,
}: {
	id: string;
	name: string;
	photoUrl?: string;
	size?: number;
	online?: boolean;
	muted?: boolean;
}) {
	const { art } = useConnectColors();
	const dot = Math.max(MIN_DOT, size * PRESENCE_DOT);
	return (
		<View
			accessibilityElementsHidden
			className={cn(muted && "opacity-50")}
			importantForAccessibility="no-hide-descendants"
			style={{ height: size, width: size }}
		>
			{photoUrl ? (
				<>
					<Image
						className="rounded-full bg-surface-secondary"
						contentFit="cover"
						source={{ uri: photoUrl }}
						style={{ height: size, width: size }}
					/>
					{online ? (
						<View
							className="absolute right-0 bottom-0 rounded-full border-[2.5px] border-background bg-success"
							style={{ height: dot, width: dot }}
						/>
					) : null}
				</>
			) : (
				<Avatar
					art={art(id)}
					initial={initialOf(name)}
					online={online}
					size={size}
				/>
			)}
		</View>
	);
}
