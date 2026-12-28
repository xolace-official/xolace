import { View } from "react-native";
import { cn } from "@/lib/cn";
import { PersonAvatar } from "../person-avatar";

const DOT = 0.27;
const LEAST_DOT = 11;

/** A Xolacer's face, with a dot while they are in the app. The words beside it say that too. */
export function Face({
	here,
	muted = false,
	name,
	photoUrl,
	size,
}: {
	here: boolean;
	muted?: boolean;
	name: string;
	photoUrl?: string;
	size: number;
}) {
	const dot = Math.max(LEAST_DOT, size * DOT);
	return (
		<View
			accessibilityElementsHidden
			className={cn(muted && "opacity-50")}
			importantForAccessibility="no-hide-descendants"
			style={{ height: size, width: size }}
		>
			<PersonAvatar name={name} photoUrl={photoUrl} size={size} />
			{here ? (
				<View
					className="absolute right-0 bottom-0 rounded-full border-[2.5px] border-background bg-success"
					style={{ height: dot, width: dot }}
				/>
			) : null}
		</View>
	);
}
