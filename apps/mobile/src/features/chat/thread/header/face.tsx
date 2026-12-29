import { View } from "react-native";
import { XolaceMark } from "@/components/shared/xolace-mark";
import { PersonAvatar } from "../../person-avatar";

const SIZE = 54;

/** Whose thread this is. The name beside it speaks for it. */
export function Face({
	deleted,
	name,
	official,
	photoUrl,
}: {
	deleted?: boolean;
	name: string;
	official?: boolean;
	photoUrl?: string;
}) {
	return (
		<View
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
		>
			{official ? (
				<XolaceMark size={SIZE} />
			) : (
				<PersonAvatar
					deleted={deleted}
					name={name}
					photoUrl={photoUrl}
					size={SIZE}
				/>
			)}
		</View>
	);
}
