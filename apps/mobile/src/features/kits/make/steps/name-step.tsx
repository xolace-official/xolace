import { KIT_COVER_KEYS, KIT_LIMITS } from "@xolace/backend/shared";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { KitCover } from "@/components/support-kit/kit-cover";
import { cn } from "@/lib/cn";
import { KIT_PAGE } from "../../copy";
import { MAKE_KIT } from "../copy";
import { WordsField } from "../item/words-field";
import { useMakeKitScreen } from "../make-data";
import type { MakeKit } from "../make-model";

const COPY = MAKE_KIT.steps.name;
const COVER = 56;

/** Its name, and a cover from the fixed set. */
export function NameStep({ kit }: { kit: MakeKit }) {
	const { actions } = useMakeKitScreen();
	return (
		<>
			<AppText accessibilityRole="header" variant="title">
				{COPY.title}
			</AppText>
			<WordsField
				example={COPY.placeholder}
				label={COPY.placeholder}
				max={KIT_LIMITS.nameMaxChars}
				onChange={actions.setName}
				testID="make-kit-name"
				value={kit.name}
			/>
			<AppText color="muted" variant="callout">
				{COPY.cover}
			</AppText>
			<View className="flex-row flex-wrap gap-3">
				{KIT_COVER_KEYS.map((key) => {
					const on = kit.coverKey === key;
					return (
						<PressScale
							accessibilityLabel={COPY.coverLabel(key)}
							accessibilityRole="radio"
							accessibilityState={{ checked: on }}
							className={cn(
								"rounded-tile border-2 p-0.5",
								on ? "border-accent" : "border-transparent"
							)}
							key={key}
							onPress={() => actions.setCover(key)}
							testID={`make-kit-cover-${key}`}
						>
							<KitCover coverKey={key} size={COVER} />
						</PressScale>
					);
				})}
			</View>
			<AppText color="subtle" variant="caption">
				{KIT_PAGE.disclaimer}
			</AppText>
		</>
	);
}
