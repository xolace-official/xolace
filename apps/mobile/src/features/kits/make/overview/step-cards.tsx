import type { ReactNode } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { KitCover } from "@/components/support-kit/kit-cover";
import type { KitNeed } from "@/components/support-kit/support-kit-model";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { MAKE_KIT } from "../copy";
import { KindIcon } from "../item/kind-icon";
import { useMakeKitScreen } from "../make-data";
import {
	inKit,
	type MakeKit,
	type MakeStep,
	STEPS,
	stillNeeded,
	toLookAt,
	wordsLine,
} from "../make-model";

const COPY = MAKE_KIT.overview;
const CHEVRON = { android: "chevron_right", ios: "chevron.right" } as const;
const SMALL_COVER = 32;

function StepCard({
	children,
	status,
	step,
}: {
	children: ReactNode;
	/** Where the step stands; `look` draws it amber. */
	status?: { look: boolean; say: string };
	step: MakeStep;
}) {
	const { actions } = useMakeKitScreen();
	const subtle = useTokenColor("subtle");
	const { label } = MAKE_KIT.steps[step];
	return (
		<PressScale
			accessibilityRole="button"
			card
			className="gap-2 rounded-card border border-border bg-surface p-4"
			haptic={playSoftPress}
			onPress={() => actions.openStep(step)}
			testID={`make-kit-card-${step}`}
		>
			<View className="flex-row items-center gap-2">
				<AppText className="flex-1" color="muted" variant="footnote">
					{`${STEPS.indexOf(step) + 1} · ${label}`}
				</AppText>
				{status ? (
					<View
						className={
							status.look ? "rounded-full bg-ember-wash px-2 py-0.5" : undefined
						}
					>
						<AppText
							color={status.look ? "emberInk" : "muted"}
							variant="caption"
							weight="semibold"
						>
							{status.say}
						</AppText>
					</View>
				) : null}
				<Icon color={subtle} name={CHEVRON} size={12} />
			</View>
			{children}
		</PressScale>
	);
}

/** The draft as four cards, each saying where it stands and opening its step. */
export function StepCards({
	kit,
	needs,
}: {
	kit: MakeKit;
	needs: readonly KitNeed[] | undefined;
}) {
	const items = inKit(kit);
	const look = toLookAt(kit).length;
	const labels = (needs ?? [])
		.filter((need) => kit.needs.includes(need.slug))
		.map((need) => need.label);
	return (
		<>
			<StepCard step="when">
				<AppText variant="callout">{kit.forWhen || COPY.whenIsIt}</AppText>
				{labels.length > 0 ? (
					<AppText color="muted" variant="footnote">
						{labels.join(" · ")}
					</AppText>
				) : null}
			</StepCard>
			<StepCard
				status={{ look: stillNeeded(kit) > 0, say: COPY.items(items.length) }}
				step="pick"
			>
				{items.map((item) => (
					<View className="flex-row items-center gap-3" key={item.key}>
						<KindIcon item={item} />
						<AppText className="flex-1" numberOfLines={1} variant="callout">
							{item.name}
						</AppText>
					</View>
				))}
			</StepCard>
			<StepCard
				status={look > 0 ? { look: true, say: COPY.toLookAt(look) } : undefined}
				step="words"
			>
				<AppText color="muted" variant="footnote">
					{wordsLine(kit)}
				</AppText>
			</StepCard>
			<StepCard step="name">
				<View className="flex-row items-center gap-3">
					<KitCover coverKey={kit.coverKey} size={SMALL_COVER} />
					<AppText className="flex-1" variant="callout">
						{kit.name || COPY.nameIt}
					</AppText>
				</View>
			</StepCard>
		</>
	);
}
