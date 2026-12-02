// PROTOTYPE (#986) A · Thread: pieces as cards above a glass composer, as in the
// ElevenLabs app. The wait and playback happen in the thread. Throwaway.
import { router } from "expo-router";
import { ScrollView, TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassSurface } from "@/components/shared/glass-surface";
import { useTokenColor } from "@/lib/use-token-color";
import {
	Chip,
	LengthMenu,
	Orb,
	PRIVACY_LINE,
	PriceLine,
	RefusalNote,
} from "./controls";
import { ThreadCard } from "./piece-parts";
import { setPlan, usePlan } from "./plan";
import { useComposerState } from "./store";
import { useDraft } from "./use-draft";

const COMPOSER_ROOM = 230;

export function VariantA() {
	const d = useDraft();
	const { pieces } = useComposerState();
	const plan = usePlan();
	const openSections = () =>
		router.push({
			params: {
				description: d.description,
				length: String(d.length),
				lyrics: d.lyricsOn ? "1" : "0",
			},
			pathname: "/pieces-prototype-sections",
		});
	const insets = useSafeAreaInsets();
	const muted = useTokenColor("muted");
	const fg = useTokenColor("foreground");

	return (
		<View className="flex-1 bg-background">
			<ScrollView
				contentContainerStyle={{ paddingBottom: COMPOSER_ROOM + insets.bottom }}
				contentInsetAdjustmentBehavior="automatic"
				keyboardDismissMode="interactive"
			>
				<View className="px-4 pt-2">
					<AppText color="subtle" variant="footnote" weight="semibold">
						Only you hear these
					</AppText>
					{pieces.map((p) => (
						<ThreadCard key={p.id} piece={p} />
					))}
				</View>
			</ScrollView>

			<KeyboardStickyView
				offset={{ closed: 0, opened: insets.bottom - 8 }}
				style={{ bottom: 0, left: 0, position: "absolute", right: 0 }}
			>
				<View className="px-3" style={{ paddingBottom: insets.bottom + 4 }}>
					<GlassSurface className="gap-2.5 px-3.5 pt-3 pb-3" radius={28}>
						<View className="flex-row flex-wrap gap-2">
							<Chip
								icon={d.lyricsOn ? "checkmark" : "plus"}
								label="Lyrics"
								on={d.lyricsOn}
								onPress={() => d.setLyricsOn(!d.lyricsOn)}
							/>
							<Chip
								icon={plan ? "checkmark" : "plus"}
								label={plan ? `${plan.sections.length} sections` : "Sections"}
								on={Boolean(plan)}
								onPress={openSections}
							/>
							<Chip
								icon="sparkles"
								label={d.drafting ? "Drafting…" : "Draft for me"}
								onPress={() =>
									d.draft(
										d.lyricsOn && d.description ? "lyrics" : "description"
									)
								}
							/>
						</View>
						{d.lyricsOn && plan ? (
							<AppText color="subtle" onPress={openSections} variant="caption">
								Your lyrics are in the sections. Tap to change them.
							</AppText>
						) : null}
						{d.lyricsOn && !plan ? (
							<View className="gap-1.5 rounded-tile bg-surface-secondary/60 p-2.5">
								<TextInput
									multiline
									onChangeText={d.setLyrics}
									placeholder="Your lyrics, or tap Draft for me"
									placeholderTextColor={muted}
									style={{
										color: fg,
										fontSize: 15,
										maxHeight: 96,
										minHeight: 40,
									}}
									value={d.lyrics}
								/>
								{d.privacySeen ? (
									<AppText color="subtle" variant="caption">
										{PRIVACY_LINE}
									</AppText>
								) : null}
							</View>
						) : null}
						{d.refusal ? (
							<RefusalNote
								kind={d.refusal.kind}
								onDismiss={() => d.setRefusal(null)}
								onUse={
									d.refusal.kind === "names"
										? () => {
												d.setDescription(
													d.refusal?.kind === "names"
														? d.refusal.suggestion
														: d.description
												);
												d.setRefusal(null);
											}
										: undefined
								}
								suggestion={
									d.refusal.kind === "names" ? d.refusal.suggestion : undefined
								}
							/>
						) : null}
						<TextInput
							multiline
							onChangeText={d.setDescription}
							placeholder="What do you want to hear?"
							placeholderTextColor={muted}
							style={{ color: fg, fontSize: 17, maxHeight: 110, minHeight: 28 }}
							value={d.description}
						/>
						<View className="flex-row items-center gap-2.5">
							<LengthMenu onChange={d.setLength} value={d.length} />
							<View className="flex-1">
								{d.busy ? (
									<AppText color="subtle" variant="caption">
										One piece at a time. This one's on its way.
									</AppText>
								) : (
									<PriceLine length={d.length} scenario={d.scenario} />
								)}
							</View>
							<Orb
								busy={d.checking}
								disabled={!d.ready}
								onPress={() =>
									d.submit(() => {
										d.setDescription("");
										d.setLyrics("");
										setPlan(null);
										if (d.kindling) {
											router.back();
										}
									})
								}
							/>
						</View>
					</GlassSurface>
				</View>
			</KeyboardStickyView>
		</View>
	);
}
