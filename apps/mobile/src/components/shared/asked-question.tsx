import { AppText } from "@/components/shared/app-text";
import { useFixedFaces } from "@/design/fonts";
import { FONTS } from "@/design/type";

/** A question of Xolace's on a card, in the mirror's face, as Reflect asks it. */
export function AskedQuestion({ children }: { children: string }) {
	const ready = useFixedFaces("mirror");
	return (
		<AppText
			accessibilityRole="header"
			className="text-[21px] leading-[26px]"
			style={ready ? { fontFamily: FONTS.mirror } : undefined}
			variant="body"
		>
			{children}
		</AppText>
	);
}
