// PROTOTYPE (#986) C · Sections: Xolace drafts a composition plan (free) that the maker
// edits section by section; generate returns to Your pieces, where it's made. Throwaway.
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { Segmented } from "@/components/shared/segmented";
import { useTokenColor } from "@/lib/use-token-color";
import { LengthMenu, PRIVACY_LINE, PriceLine, RefusalNote } from "./controls";
import { clock } from "./piece-parts";
import { priceOf } from "./store";
import { useDraft } from "./use-draft";

type Section = {
	name: string;
	weight: number;
	styles: string[];
	lines: string;
};

const PLAN = (lyrics: boolean): Section[] => [
	{ lines: "", name: "Intro", styles: ["soft piano", "room tone"], weight: 1 },
	{
		lines: lyrics
			? "Morning finds the window first\nLight comes in before I do"
			: "",
		name: "Verse",
		styles: ["acoustic guitar", "close vocal"],
		weight: 2,
	},
	{
		lines: lyrics
			? "I don't have to have it figured\nJust to let the day come through"
			: "",
		name: "Chorus",
		styles: ["strings swell", "warm harmony"],
		weight: 2,
	},
	{ lines: "", name: "Outro", styles: ["piano alone", "fade"], weight: 1 },
];

export function VariantC() {
	const d = useDraft();
	const [plan, setPlan] = useState<Section[] | null>(null);
	const [styles, setStyles] = useState([
		"warm",
		"unhurried",
		"hopeful",
		"acoustic",
	]);
	const [planning, setPlanning] = useState(false);
	const insets = useSafeAreaInsets();
	const muted = useTokenColor("muted");
	const fg = useTokenColor("foreground");
	const total = plan?.reduce((a, s) => a + s.weight, 0) ?? 1;

	const draftPlan = () => {
		setPlanning(true);
		setTimeout(() => {
			setPlan(PLAN(d.lyricsOn));
			setPlanning(false);
		}, 1100);
	};
	const edit = (i: number, p: Partial<Section>) =>
		setPlan(
			(cur) => cur?.map((s, j) => (j === i ? { ...s, ...p } : s)) ?? null
		);

	return (
		<View className="flex-1 bg-background">
			<ScrollView
				contentContainerClassName="gap-4 px-4 pt-2"
				contentContainerStyle={{ paddingBottom: 190 + insets.bottom }}
				contentInsetAdjustmentBehavior="automatic"
				keyboardDismissMode="interactive"
			>
				<View className="gap-2 rounded-card border-continuous bg-surface p-4">
					<TextInput
						multiline
						onChangeText={d.setDescription}
						placeholder="What's it for? A feeling, a moment, a sound."
						placeholderTextColor={muted}
						style={{ color: fg, fontSize: 17, minHeight: 64 }}
						value={d.description}
					/>
				</View>
				<Segmented
					onChange={(v) => d.setLyricsOn(v === "lyrics")}
					options={[
						{ id: "instrumental", label: "Instrumental" },
						{ id: "lyrics", label: "With lyrics" },
					]}
					value={d.lyricsOn ? "lyrics" : "instrumental"}
				/>
				{plan ? null : (
					<PressScale
						className="flex-row items-center justify-center gap-2 rounded-full bg-surface-secondary py-3"
						disabled={planning || d.description.trim().length < 3}
						onPress={draftPlan}
					>
						{planning ? (
							<ActivityIndicator />
						) : (
							<Icon color={fg} name="sparkles" size={15} />
						)}
						<AppText variant="callout" weight="semibold">
							{planning
								? "Drafting the sections…"
								: "Draft the sections · free"}
						</AppText>
					</PressScale>
				)}
				{plan ? (
					<>
						<View className="gap-2">
							<AppText color="subtle" variant="footnote" weight="semibold">
								The whole piece
							</AppText>
							<View className="flex-row flex-wrap gap-2">
								{styles.map((s) => (
									<PressScale
										className="flex-row items-center gap-1 rounded-full bg-surface-secondary px-3 py-1.5"
										key={s}
										onPress={() => setStyles(styles.filter((x) => x !== s))}
									>
										<AppText variant="footnote" weight="semibold">
											{s}
										</AppText>
										<Icon color={muted} name="xmark" size={9} />
									</PressScale>
								))}
							</View>
						</View>
						{plan.map((s, i) => (
							<View
								className="gap-2 rounded-card border-continuous bg-surface p-4"
								key={s.name}
							>
								<View className="flex-row items-baseline justify-between">
									<AppText variant="headline" weight="bold">
										{s.name}
									</AppText>
									<AppText color="subtle" variant="caption">
										{clock((d.length * s.weight) / total)}
									</AppText>
								</View>
								<AppText color="muted" variant="footnote">
									{s.styles.join(" · ")}
								</AppText>
								{d.lyricsOn && s.name !== "Intro" && s.name !== "Outro" ? (
									<TextInput
										multiline
										onChangeText={(t) => edit(i, { lines: t })}
										placeholder="Lines for this part"
										placeholderTextColor={muted}
										style={{ color: fg, fontSize: 16, minHeight: 44 }}
										value={s.lines}
									/>
								) : null}
							</View>
						))}
						{d.lyricsOn ? (
							<AppText color="subtle" variant="caption">
								{PRIVACY_LINE}
							</AppText>
						) : null}
						<PressScale className="self-center" onPress={draftPlan}>
							<AppText color="accent" variant="footnote" weight="semibold">
								Draft again
							</AppText>
						</PressScale>
					</>
				) : null}
				{d.refusal ? (
					<RefusalNote
						kind={d.refusal.kind}
						onDismiss={() => d.setRefusal(null)}
						suggestion={
							d.refusal.kind === "names" ? d.refusal.suggestion : undefined
						}
					/>
				) : null}
			</ScrollView>
			<View
				className="absolute inset-x-0 bottom-0 gap-2.5 bg-background px-4 pt-3"
				style={{ paddingBottom: insets.bottom + 8 }}
			>
				<View className="flex-row items-center gap-3">
					<LengthMenu onChange={d.setLength} value={d.length} />
					<View className="flex-1">
						{d.busy ? (
							<AppText color="subtle" variant="caption">
								One piece at a time.
							</AppText>
						) : (
							<PriceLine length={d.length} scenario={d.scenario} />
						)}
					</View>
				</View>
				<CtaButton
					busy={d.checking}
					disabled={!(d.ready && plan)}
					label={
						d.checking ? "Checking…" : `Make it · ${priceOf(d.length)} credits`
					}
					onPress={() => d.submit(() => router.back())}
				/>
			</View>
		</View>
	);
}
