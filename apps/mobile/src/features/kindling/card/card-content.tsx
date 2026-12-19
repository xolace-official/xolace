import { Image } from "expo-image";
import { type ReactNode, useEffect } from "react";
import { View } from "react-native";
import { AiLabel } from "@/components/shared/ai-label";
import { AppText } from "@/components/shared/app-text";
import { COPY } from "../copy";
import {
	type CardRow,
	cardText,
	type TrailTwig,
	type TwigState,
} from "../kindling-model";
import { CAMPFIRE_STILL, isCleanPose, poseOf } from "../poses";
import { SwapText } from "../swap-text";
import type { KindlingColours } from "../trail/kindling-colours";
import {
	type CardHandlers,
	CardLinks,
	otherLink,
	rowFor,
	WAITING,
} from "./card-actions";
import { RowSwap } from "./row-swap";

const THUMB = 50;
const CLEAN = { top: 5, width: 40 };

interface Props {
	c: KindlingColours;
	h: CardHandlers;
	id: number;
	matching: string | null;
	reduced: boolean;
	states: readonly TwigState[];
	twigs: readonly TrailTwig[];
}

export function CardContent({
	id,
	twigs,
	states,
	matching,
	reduced,
	c,
	h,
}: Props) {
	const text = cardText(twigs, states, id);
	const twig = twigs[id];
	let eyebrowColor = c.ink3;
	if (text.tone === "violet") {
		eyebrowColor = c.violet;
	} else if (text.tone === "ember") {
		eyebrowColor = c.emberInk;
	}

	const row = (r: CardRow): ReactNode => rowFor(r, { h, id, matching, twig });
	const offering = text.row === "offer" ? twig?.id : undefined;
	const { onOfferShown } = h;
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the card offered Make, once per twig on this device.
	useEffect(() => {
		if (offering) {
			onOfferShown(offering);
		}
	}, [offering, onOfferShown]);

	return (
		<View className="px-4.5 pt-4.5 pb-4">
			<View className="flex-row items-center gap-3">
				<Thumb c={c} twig={twig} />
				<View className="flex-1">
					<SwapText
						className="text-[11px] uppercase leading-[14px] tracking-[1px]"
						color={eyebrowColor}
						mode="fade"
						reduced={reduced}
						text={text.eyebrow}
						variant="caption"
						weight="bold"
					/>
					<AppText
						accessibilityRole="header"
						className="mt-0.75 tracking-[-0.3px]"
						variant="headline"
						weight="semibold"
					>
						{text.title}
					</AppText>
				</View>
			</View>
			<AppText
				className="mt-2.5 text-[15px] leading-[21px]"
				color="muted"
				variant="body"
			>
				{text.why}
			</AppText>
			{twig?.detail ? (
				<AppText className="mt-1.5" color="subtle" variant="footnote">
					{twig.detail}
				</AppText>
			) : null}
			{text.note ? (
				<AppText className="mt-1.5" color="subtle" variant="footnote">
					{text.note}
				</AppText>
			) : null}
			{text.ai ? <AiLabel className="mt-2" text={COPY.aiLabel} /> : null}
			{twig && WAITING.includes(text.row) ? (
				<CardLinks
					browse={twig.browsable ? () => h.onBrowse(id) : null}
					other={otherLink(twig, text.row, id, h)}
				/>
			) : null}
			<RowSwap id={text.row} reduced={reduced} render={row} />
		</View>
	);
}

function Thumb({
	twig,
	c,
}: {
	twig: TrailTwig | undefined;
	c: KindlingColours;
}) {
	const clean = twig ? isCleanPose(twig.kind) : true;
	return (
		<View
			accessibilityElementsHidden
			className="overflow-hidden rounded-full"
			importantForAccessibility="no-hide-descendants"
			style={{
				backgroundColor: twig ? c.tints[twig.tint] : c.tints.fire,
				height: THUMB,
				width: THUMB,
			}}
		>
			<Image
				accessible={false}
				contentFit={clean ? "contain" : "cover"}
				contentPosition="top center"
				source={twig ? poseOf(twig.kind) : CAMPFIRE_STILL}
				style={
					clean
						? {
								height: CLEAN.width * 2,
								left: (THUMB - CLEAN.width) / 2,
								position: "absolute",
								top: CLEAN.top,
								width: CLEAN.width,
							}
						: { height: THUMB, width: THUMB }
				}
			/>
		</View>
	);
}
