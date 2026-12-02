// PROTOTYPE (#986) B · One piece: a focused page. Generate turns the page into the
// wait, then into the piece itself (cover, scrubber, lyrics). Throwaway.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withRepeat,
	withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { Segmented } from "@/components/shared/segmented";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";
import { Cover } from "../parts";
import { PRIVACY_LINE, PriceLine, RefusalNote } from "./controls";
import {
	clock,
	LyricsView,
	statusLine,
	usePlayback,
	Waveform,
} from "./piece-parts";
import {
	LENGTHS,
	type Length,
	lengthLabel,
	type MakerPiece,
	priceOf,
	useComposerState,
} from "./store";
import { type DraftApi, useDraft } from "./use-draft";

export function VariantB() {
	const d = useDraft();
	const { pieces } = useComposerState();
	const [id, setId] = useState<string | null>(null);
	const piece = pieces.find((p) => p.id === id);
	const failed = piece?.status === "failed";
	if (id && piece && !failed) {
		return <Made onAnother={() => setId(null)} piece={piece} />;
	}
	return (
		<Compose
			d={d}
			failed={failed}
			onStarted={(i) => (d.kindling ? router.back() : setId(i))}
		/>
	);
}

function Compose({
	d,
	failed,
	onStarted,
}: {
	d: DraftApi;
	failed: boolean;
	onStarted: (id: string) => void;
}) {
	const insets = useSafeAreaInsets();
	const muted = useTokenColor("muted");
	const fg = useTokenColor("foreground");
	const input = { color: fg, fontSize: 17 };
	return (
		<View className="flex-1 bg-background">
			<ScrollView
				contentContainerClassName="gap-5 px-4 pt-2"
				contentContainerStyle={{ paddingBottom: 160 + insets.bottom }}
				contentInsetAdjustmentBehavior="automatic"
				keyboardDismissMode="interactive"
			>
				{failed ? (
					<AppText color="dangerInk" variant="footnote" weight="semibold">
						That one didn't come through. Your credits are back, and your words
						are still here.
					</AppText>
				) : null}
				<Section title="What do you want to hear?">
					<View className="gap-2 rounded-card border-continuous bg-surface p-4">
						<TextInput
							multiline
							onChangeText={d.setDescription}
							placeholder="A feeling, a moment, a sound. Say it however it comes."
							placeholderTextColor={muted}
							style={{ ...input, minHeight: 96 }}
							value={d.description}
						/>
						<DraftLink
							busy={d.drafting === "description"}
							label="Draft one for me"
							onPress={() => d.draft("description")}
						/>
					</View>
				</Section>
				<Section title="Words">
					<Segmented
						onChange={(v) => d.setLyricsOn(v === "lyrics")}
						options={[
							{ id: "instrumental", label: "Instrumental" },
							{ id: "lyrics", label: "With lyrics" },
						]}
						value={d.lyricsOn ? "lyrics" : "instrumental"}
					/>
					{d.lyricsOn ? (
						<View className="gap-2 rounded-card border-continuous bg-surface p-4">
							<TextInput
								multiline
								onChangeText={d.setLyrics}
								placeholder="Write your own lyrics"
								placeholderTextColor={muted}
								style={{ ...input, minHeight: 110 }}
								value={d.lyrics}
							/>
							<DraftLink
								busy={d.drafting === "lyrics"}
								label="Draft lyrics for me"
								onPress={() => d.draft("lyrics")}
							/>
							{d.privacySeen ? (
								<AppText color="subtle" variant="caption">
									{PRIVACY_LINE}
								</AppText>
							) : null}
						</View>
					) : null}
				</Section>
				<Section title="How long?">
					<Segmented
						onChange={(v) => d.setLength(Number(v) as Length)}
						options={LENGTHS.map((l) => ({
							id: String(l),
							label: lengthLabel(l),
						}))}
						value={String(d.length)}
					/>
				</Section>
				{d.refusal ? (
					<RefusalNote
						kind={d.refusal.kind}
						onDismiss={() => d.setRefusal(null)}
						onUse={
							d.refusal.kind === "names"
								? () => {
										d.setDescription(
											d.refusal?.kind === "names" ? d.refusal.suggestion : ""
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
			</ScrollView>
			<View
				className="absolute inset-x-0 bottom-0 gap-2 bg-background px-4 pt-3"
				style={{ paddingBottom: insets.bottom + 8 }}
			>
				<View className="items-center">
					{d.busy ? (
						<AppText color="subtle" variant="caption">
							One piece at a time. Yours is on its way.
						</AppText>
					) : (
						<PriceLine length={d.length} scenario={d.scenario} />
					)}
				</View>
				<CtaButton
					busy={d.checking}
					disabled={!d.ready}
					label={
						d.checking ? "Checking…" : `Make it · ${priceOf(d.length)} credits`
					}
					onPress={() => d.submit(onStarted)}
				/>
			</View>
		</View>
	);
}

function Made({
	piece,
	onAnother,
}: {
	piece: MakerPiece;
	onAnother: () => void;
}) {
	const ready = piece.status === "ready";
	const reduced = useEffectiveReducedMotion();
	const s = useSharedValue(1);
	useEffect(() => {
		s.set(
			ready || reduced
				? withTiming(1)
				: withRepeat(withTiming(1.05, { duration: 2400 }), -1, true)
		);
	}, [ready, reduced, s]);
	const breathe = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
	const pb = usePlayback(piece.durationSec);
	const ink = useTokenColor("background");
	const insets = useSafeAreaInsets();
	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="items-center gap-5 px-6 pt-6"
			contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
			contentInsetAdjustmentBehavior="automatic"
		>
			<Animated.View style={breathe}>
				<Cover piece={piece} size={240} />
			</Animated.View>
			<View className="items-center gap-1">
				<AppText className="text-center" variant="title" weight="bold">
					{piece.title}
				</AppText>
				<AppText color="muted" variant="callout">
					{statusLine(piece)}
				</AppText>
			</View>
			{ready ? (
				<>
					<View className="w-full flex-row items-center gap-3">
						<AppText color="subtle" variant="caption">
							{clock(pb.at)}
						</AppText>
						<Waveform
							height={36}
							progress={pb.at / piece.durationSec}
							seed={piece.id}
						/>
						<AppText color="subtle" variant="caption">
							{clock(piece.durationSec)}
						</AppText>
					</View>
					<PressScale
						accessibilityLabel={pb.playing ? "Pause" : "Play"}
						className="h-16 w-16 items-center justify-center rounded-full bg-foreground"
						onPress={pb.toggle}
					>
						<Icon
							color={ink}
							name={pb.playing ? "pause.fill" : "play.fill"}
							size={26}
						/>
					</PressScale>
					{piece.lyricsText ? (
						<View className="w-full">
							<LyricsView
								at={pb.at}
								durationSec={piece.durationSec}
								lyrics={piece.lyricsText}
								onSeek={pb.seek}
							/>
						</View>
					) : null}
					<PressScale onPress={onAnother}>
						<AppText color="accent" variant="callout" weight="semibold">
							Make another
						</AppText>
					</PressScale>
				</>
			) : (
				<View className="items-center gap-4">
					<AppText className="text-center" color="muted" variant="callout">
						You can leave. It keeps going, and it'll be waiting in Your pieces.
					</AppText>
					<PressScale onPress={() => router.back()}>
						<AppText color="accent" variant="callout" weight="semibold">
							Back to Your pieces
						</AppText>
					</PressScale>
				</View>
			)}
		</ScrollView>
	);
}

function Section({
	title,
	children,
}: {
	title: string;
	children: React.ReactNode;
}) {
	return (
		<View className="gap-2.5">
			<AppText variant="headline" weight="bold">
				{title}
			</AppText>
			{children}
		</View>
	);
}

function DraftLink({
	label,
	busy,
	onPress,
}: {
	label: string;
	busy: boolean;
	onPress: () => void;
}) {
	const accent = useTokenColor("accent");
	return (
		<PressScale
			className="flex-row items-center gap-1.5 self-start"
			onPress={onPress}
		>
			<Icon color={accent} name="sparkles" size={13} />
			<AppText color="accent" variant="footnote" weight="semibold">
				{busy ? "Drafting…" : label}
			</AppText>
		</PressScale>
	);
}
