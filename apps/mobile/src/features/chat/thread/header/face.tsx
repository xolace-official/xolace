import { View } from "react-native";
import { PersonAvatar } from "../../person-avatar";

const SIZE = 54;

/** Whose thread this is. The name beside it speaks for it. */
export function Face({ name, photoUrl }: { name: string; photoUrl?: string }) {
	return (
		<View
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
		>
			<PersonAvatar name={name} photoUrl={photoUrl} size={SIZE} />
		</View>
	);
}
