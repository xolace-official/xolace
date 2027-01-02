import type { ReactNode } from "react";
import { Avatar } from "@/components/shared/avatar";
import { Image } from "@/components/shared/styled";
import { usePhoto } from "@/lib/use-photo";
import { useTokenColor } from "@/lib/use-token-color";

/** Someone's photo, or their initial while there is none to show. `fallback` stands in for that. */
export function PhotoAvatar({
	fallback,
	name,
	photoUrl,
	size,
}: {
	fallback?: ReactNode;
	name: string;
	photoUrl?: string;
	size: number;
}) {
	const from = useTokenColor("connect-art-violet-from");
	const to = useTokenColor("connect-art-violet-to");
	const { onError, onLoad, shown } = usePhoto(photoUrl);
	if (shown) {
		return (
			<Image
				className="rounded-full bg-surface-secondary"
				contentFit="cover"
				onError={onError}
				onLoad={onLoad}
				source={shown}
				style={{ height: size, width: size }}
			/>
		);
	}
	return (
		fallback ?? (
			<Avatar
				art={[from, to]}
				// Whole, when it is an emoji: `charAt` would give half of one.
				initial={(Array.from(name.trim())[0] ?? "").toLocaleUpperCase()}
				size={size}
			/>
		)
	);
}
