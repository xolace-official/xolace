import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";

/** Talk's "is an AI" fact draws the same glyph, so every AI disclosure reads as one mark. */
const SPARKLES: IconName = { android: "auto_awesome", ios: "sparkles" };
const GLYPH = 11;

/**
 * The quiet line under text an AI wrote for the user (the mirror, Kindling's reasons,
 * a Trusted Bridge draft). Talk says it's an AI in its own facts; everything else
 * the model writes carries this, so a reader always knows a person didn't write it
 * (California SB 243, New York's AI companion law, the EU AI Act's Article 50).
 * Draw it only while the text on screen came from the model, never over a template.
 */
export function AiLabel({
	text,
	className,
}: {
	text: string;
	className?: string;
}) {
	const subtle = useTokenColor("subtle");
	return (
		<View className={cn("flex-row items-center gap-1", className)}>
			<View
				accessibilityElementsHidden
				importantForAccessibility="no-hide-descendants"
			>
				<Icon color={subtle} name={SPARKLES} size={GLYPH} />
			</View>
			<AppText color="subtle" variant="caption">
				{text}
			</AppText>
		</View>
	);
}
