// PROTOTYPE (#986): the full section editor, as a sheet over the thread composer (the
// ElevenLabs settings sheet: ✕, title, ✓). Drafting is free; ✓ keeps the plan for the
// next piece, ✕ leaves it as it was. Throwaway.
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { PRIVACY_LINE } from "./controls";
import { clock } from "./piece-parts";
import {
	draftPlan,
	getPlan,
	newSection,
	type Plan,
	type Section,
	setPlan,
	sung,
} from "./plan";
import { lengthLabel } from "./store";

const DRAFT_MS = 1100;

export function SectionsSheet() {
	const q = useLocalSearchParams<{
		description?: string;
		lyrics?: string;
		length?: string;
	}>();
	const lyrics = q.lyrics === "1";
	const length = Number(q.length ?? 60);
	const [work, setWork] = useState<Plan | null>(getPlan());
	const [drafting, setDrafting] = useState(false);
	const insets = useSafeAreaInsets();
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const page = useTokenColor("background");
	const total = work?.sections.reduce((a, s) => a + s.weight, 0) ?? 1;

	const draft = () => {
		setDrafting(true);
		setTimeout(() => {
			setWork(draftPlan(lyrics));
			setDrafting(false);
		}, DRAFT_MS);
	};
	const edit = (sid: string, p: Partial<Section>) =>
		setWork((w) =>
			w
				? {
						...w,
						sections: w.sections.map((s) =>
							s.id === sid ? { ...s, ...p } : s
						),
					}
				: w
		);
	const drop = (sid: string) =>
		setWork((w) =>
			w ? { ...w, sections: w.sections.filter((s) => s.id !== sid) } : w
		);

	return (
		<View className="flex-1">
			<ScrollView
				contentContainerClassName="gap-3"
				contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
				keyboardDismissMode="interactive"
				stickyHeaderIndices={[0]}
			>
				<View className="flex-row items-center justify-between bg-surface px-4 pt-5 pb-3">
					<GlassButton
						accessibilityLabel="Close"
						className="h-11 w-11 items-center justify-center"
						fill="secondary"
						onPress={() => router.back()}
					>
						<Icon color={fg} name="xmark" size={15} weight="semibold" />
					</GlassButton>
					<View className="items-center">
						<AppText variant="headline" weight="bold">
							Sections
						</AppText>
						<AppText color="subtle" variant="caption">
							{lengthLabel(length as never)} ·{" "}
							{lyrics ? "with lyrics" : "instrumental"}
						</AppText>
					</View>
					<GlassButton
						accessibilityLabel="Use these sections"
						className="h-11 w-11 items-center justify-center"
						onPress={() => {
							setPlan(work);
							router.back();
						}}
					>
						<Icon color={page} name="checkmark" size={16} weight="bold" />
					</GlassButton>
				</View>
				<View className="gap-3 px-4">
					{q.description ? (
						<AppText
							color="muted"
							numberOfLines={2}
							variant="footnote"
						>{`“${q.description}”`}</AppText>
					) : null}
					{work ? (
						<>
							<AppText color="subtle" variant="footnote" weight="semibold">
								The whole piece
							</AppText>
							<View className="flex-row flex-wrap gap-2">
								{work.styles.map((s) => (
									<StyleChip
										key={s}
										label={s}
										onRemove={() =>
											setWork({
												...work,
												styles: work.styles.filter((x) => x !== s),
											})
										}
									/>
								))}
							</View>
							{lyrics ? null : (
								<AppText color="subtle" variant="caption">
									Instrumental, so the parts carry no words. Turn on Lyrics to
									write lines for each one.
								</AppText>
							)}
							{work.sections.map((s) => (
								<View
									className="gap-2 rounded-card border-continuous bg-surface-secondary p-4"
									key={s.id}
								>
									<View className="flex-row items-center gap-2">
										<TextInput
											className="font-display-bold"
											onChangeText={(t) => edit(s.id, { name: t })}
											style={{ color: fg, flex: 1, fontSize: 17 }}
											value={s.name}
										/>
										<Stepper
											onChange={(w) => edit(s.id, { weight: w })}
											value={s.weight}
										/>
										<AppText
											className="w-10 text-right"
											color="subtle"
											variant="caption"
										>
											{clock((length * s.weight) / total)}
										</AppText>
										<PressScale
											accessibilityLabel={`Remove ${s.name}`}
											hitSlop={8}
											onPress={() => drop(s.id)}
										>
											<Icon color={muted} name="xmark" size={11} />
										</PressScale>
									</View>
									<View className="flex-row flex-wrap gap-1.5">
										{s.styles.map((st) => (
											<StyleChip
												key={st}
												label={st}
												onRemove={() =>
													edit(s.id, {
														styles: s.styles.filter((x) => x !== st),
													})
												}
												small
											/>
										))}
									</View>
									{lyrics && sung(s) ? (
										<TextInput
											multiline
											onChangeText={(t) => edit(s.id, { lines: t })}
											placeholder="Lines for this part"
											placeholderTextColor={muted}
											style={{ color: fg, fontSize: 16, minHeight: 44 }}
											value={s.lines}
										/>
									) : null}
								</View>
							))}
							<PressScale
								className="flex-row items-center justify-center gap-1.5 rounded-full border border-separator py-3"
								onPress={() =>
									setWork({
										...work,
										sections: [...work.sections, newSection(lyrics)],
									})
								}
							>
								<Icon color={fg} name="plus" size={12} weight="semibold" />
								<AppText variant="callout" weight="semibold">
									Add a section
								</AppText>
							</PressScale>
							{lyrics ? (
								<AppText color="subtle" variant="caption">
									{PRIVACY_LINE}
								</AppText>
							) : null}
							<View className="flex-row justify-center gap-6 pt-1">
								<PressScale onPress={draft}>
									<AppText color="accent" variant="footnote" weight="semibold">
										{drafting ? "Drafting…" : "Draft again · free"}
									</AppText>
								</PressScale>
								<PressScale onPress={() => setWork(null)}>
									<AppText color="muted" variant="footnote" weight="semibold">
										Clear sections
									</AppText>
								</PressScale>
							</View>
						</>
					) : (
						<View className="items-center gap-3 pt-10">
							<AppText className="text-center" color="muted" variant="callout">
								Xolace drafts the parts of your piece from your description.
								Change any of it. Drafting is free.
							</AppText>
							<PressScale
								className="flex-row items-center gap-2 rounded-full bg-surface-secondary px-5 py-3"
								disabled={drafting || !q.description}
								onPress={draft}
							>
								{drafting ? (
									<ActivityIndicator />
								) : (
									<Icon color={fg} name="sparkles" size={15} />
								)}
								<AppText variant="callout" weight="semibold">
									{drafting
										? "Drafting the sections…"
										: "Draft the sections · free"}
								</AppText>
							</PressScale>
							{q.description ? null : (
								<AppText color="subtle" variant="caption">
									Say what you want to hear first.
								</AppText>
							)}
						</View>
					)}
				</View>
			</ScrollView>
		</View>
	);
}

function StyleChip({
	label,
	onRemove,
	small,
}: {
	label: string;
	onRemove: () => void;
	small?: boolean;
}) {
	const muted = useTokenColor("muted");
	return (
		<PressScale
			accessibilityLabel={`Remove ${label}`}
			className={`flex-row items-center gap-1 rounded-full ${small ? "bg-surface px-2.5 py-1" : "bg-surface-secondary px-3 py-1.5"}`}
			onPress={onRemove}
		>
			<AppText variant={small ? "caption" : "footnote"} weight="semibold">
				{label}
			</AppText>
			<Icon color={muted} name="xmark" size={8} />
		</PressScale>
	);
}

/** Shorter or longer, relative to the other parts. */
function Stepper({
	value,
	onChange,
}: {
	value: number;
	onChange: (v: number) => void;
}) {
	const fg = useTokenColor("foreground");
	return (
		<View className="flex-row items-center gap-0.5 rounded-full bg-surface px-1">
			<PressScale
				accessibilityLabel="Shorter"
				className="p-1.5"
				disabled={value <= 1}
				onPress={() => onChange(value - 1)}
			>
				<Icon color={fg} name="minus" size={10} weight="bold" />
			</PressScale>
			<PressScale
				accessibilityLabel="Longer"
				className="p-1.5"
				disabled={value >= 4}
				onPress={() => onChange(value + 1)}
			>
				<Icon color={fg} name="plus" size={10} weight="bold" />
			</PressScale>
		</View>
	);
}
