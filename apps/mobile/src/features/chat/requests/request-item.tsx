import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { COPY } from "../copy";
import { LEAD, Lined } from "../list/lined";
import { PersonAvatar } from "../person-avatar";
import { type RequestRow, spokenRequest } from "./requests-model";

/** A request in the list of them. Its card has the rest. */
export function RequestItem({
	onOpen,
	request,
}: {
	onOpen: (id: RequestRow["id"]) => void;
	request: RequestRow;
}) {
	const { avatarUrl, from, id, left, name } = request;
	return (
		<PressScale
			accessibilityLabel={spokenRequest(request)}
			card
			className="flex-row items-center gap-3 pl-4"
			onPress={() => onOpen(id)}
			testID="request-row"
		>
			<PersonAvatar name={name} photoUrl={avatarUrl} size={LEAD} />
			<Lined>
				<View className="flex-row flex-wrap items-center gap-x-1.5">
					<AppText variant="subhead" weight="semibold">
						{name}
					</AppText>
					<AppText color="accentInk" variant="caption" weight="semibold">
						· {COPY.requests.status}
					</AppText>
				</View>
				<AppText color="muted" variant="detail">
					{from} · {left.text}
				</AppText>
			</Lined>
		</PressScale>
	);
}
