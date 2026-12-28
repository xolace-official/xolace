import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Card } from "@/components/shared/card";
import { Face } from "./face";
import type { RosterCard } from "./roster-model";

const FACE = 52;

/** One thing to a screen reader, with why they can't be asked. */
export function XolacerCard({
	card,
	onOpen,
}: {
	card: RosterCard;
	onOpen: (id: RosterCard["id"]) => void;
}) {
	const { bio, caption, here, id, muted, name, photoUrl } = card;
	const { presence, rating, spoken, tags } = card;
	return (
		<Card
			className="mb-3 gap-3 p-4"
			flat
			label={spoken}
			onPress={() => onOpen(id)}
		>
			<View className="flex-row items-center gap-3">
				<Face
					here={here}
					muted={muted}
					name={name}
					photoUrl={photoUrl}
					size={FACE}
				/>
				<View className="min-w-0 flex-1">
					<AppText numberOfLines={1} variant="body" weight="semibold">
						{name}
					</AppText>
					<AppText color="muted" variant="detail">
						{[presence, rating].filter(Boolean).join(" · ")}
					</AppText>
				</View>
			</View>
			{bio ? (
				<AppText numberOfLines={2} variant="callout">
					“{bio}”
				</AppText>
			) : null}
			{tags ? (
				<AppText color="muted" numberOfLines={2} variant="detail">
					{tags}
				</AppText>
			) : null}
			{caption ? (
				<AppText color="accentInk" variant="detail" weight="medium">
					{caption}
				</AppText>
			) : null}
		</Card>
	);
}
