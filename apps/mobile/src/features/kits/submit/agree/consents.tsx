import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_SUBMIT } from "../copy";
import { useKitForShelf, useSubmitScreen } from "../submit-data";
import { CONSENTS } from "../submit-model";

const COPY = KIT_SUBMIT.consents;
const CHECK = { android: "check", ios: "checkmark" } as const;

/** The three consents (#1193), each its own yes and none ticked for them. */
export function Consents() {
	const { actions } = useSubmitScreen();
	const { consents, start } = useKitForShelf();
	const ink = useTokenColor("accent-foreground");
	return (
		<View className="gap-2">
			<AppText accessibilityRole="header" className="px-1" variant="headline">
				{COPY.title}
			</AppText>
			{CONSENTS.map((one) => {
				const on = consents[one];
				const words =
					one === "licence" && start.hasPiece ? COPY.licencePiece : COPY[one];
				return (
					<PressScale
						accessibilityLabel={words}
						accessibilityRole="checkbox"
						accessibilityState={{ checked: on }}
						className="flex-row items-center gap-3 px-1 py-2"
						key={one}
						onPress={() => actions.toggleConsent(one)}
						testID={`kit-submit-consent-${one}`}
					>
						<View
							className={cn(
								"h-7 w-7 items-center justify-center rounded-full border",
								on ? "border-accent bg-accent" : "border-border"
							)}
						>
							{on ? <Icon color={ink} name={CHECK} size={13} /> : null}
						</View>
						<AppText className="flex-1" variant="callout">
							{words}
						</AppText>
					</PressScale>
				);
			})}
		</View>
	);
}
