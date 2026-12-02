// PROTOTYPE (#987): rough shared parts for the three placements. Throwaway.
import { router } from "expo-router";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { LinearGradient } from "@/components/shared/styled";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor, useTokenColors } from "@/lib/use-token-color";
import { COPY, PIECES, type ProtoPiece } from "./fixtures";

export const openComposer = (from?: "kindling") => {
	playSoftPress();
	router.push({
		params: from ? { from } : {},
		pathname: "/pieces-prototype-compose",
	});
};

export const openAllPieces = () => {
	playSoftPress();
	router.push("/pieces-prototype");
};

const playPiece = (p: ProtoPiece) => {
	playSoftPress();
	if (p.making) {
		Alert.alert(p.title, "Still being made. It plays here once it's ready.");
		return;
	}
	router.push({ params: { id: p.id }, pathname: "/pieces-prototype-player" });
};

export function Cover({ piece, size }: { piece: ProtoPiece; size: number }) {
	const [a, b] = useTokenColors(piece.wash);
	const ink = useTokenColor("foreground");
	return (
		<LinearGradient
			className="items-center justify-center border-continuous"
			colors={[a, b]}
			end={{ x: 1, y: 1 }}
			start={{ x: 0, y: 0 }}
			style={{ borderRadius: size * 0.22, height: size, width: size }}
		>
			{piece.making ? (
				<ActivityIndicator color={ink} />
			) : (
				<Icon
					color={ink}
					name={{ android: "music_note", ios: "music.note" }}
					size={size * 0.32}
				/>
			)}
		</LinearGradient>
	);
}

export function PieceRow({ piece }: { piece: ProtoPiece }) {
	const meta = (
		piece.status === "waiting"
			? ["Waiting to start"]
			: piece.status === "making"
				? ["Being made · about a minute"]
				: [piece.made, piece.length, piece.lyrics ? COPY.withLyrics : ""]
	)
		.filter(Boolean)
		.join(" · ");
	return (
		<PressScale
			className="flex-row items-center gap-3 py-2.5"
			onPress={() => playPiece(piece)}
		>
			<Cover piece={piece} size={56} />
			<View className="flex-1 gap-0.5">
				<AppText numberOfLines={1} variant="body" weight="semibold">
					{piece.title}
				</AppText>
				<AppText color="muted" numberOfLines={1} variant="footnote">
					{piece.description}
				</AppText>
				<AppText color="subtle" variant="caption">
					{meta}
				</AppText>
			</View>
		</PressScale>
	);
}

export function PieceShelf({ title = COPY.allTitle }: { title?: string }) {
	return (
		<View className="gap-2.5">
			<View className="flex-row items-baseline justify-between px-4">
				<AppText variant="headline" weight="bold">
					{title}
				</AppText>
				<PressScale onPress={openAllPieces}>
					<AppText color="accent" variant="callout" weight="semibold">
						{COPY.seeAll}
					</AppText>
				</PressScale>
			</View>
			<ScrollView
				contentContainerClassName="gap-3 px-4"
				horizontal
				showsHorizontalScrollIndicator={false}
			>
				<MakeTile />
				{PIECES.map((p) => (
					<PressScale
						className="w-32 gap-1.5"
						key={p.id}
						onPress={() => playPiece(p)}
					>
						<Cover piece={p} size={128} />
						<AppText numberOfLines={1} variant="footnote" weight="semibold">
							{p.title}
						</AppText>
						<AppText color="subtle" variant="caption">
							{p.making ? "Making…" : p.length}
						</AppText>
					</PressScale>
				))}
			</ScrollView>
		</View>
	);
}

function MakeTile() {
	const ink = useTokenColor("muted");
	return (
		<PressScale className="w-32 gap-1.5" onPress={() => openComposer()}>
			<View className="h-32 w-32 items-center justify-center rounded-[28px] border border-continuous border-muted/50 border-dashed">
				<Icon color={ink} name={{ android: "add", ios: "plus" }} size={30} />
			</View>
			<AppText numberOfLines={1} variant="footnote" weight="semibold">
				{COPY.make}
			</AppText>
		</PressScale>
	);
}

/** The ElevenLabs-style full-width pill, in Xolace words. */
export function MakePill({ className }: { className?: string }) {
	const page = useTokenColor("background");
	return (
		<GlassButton
			className={`h-12 flex-row items-center justify-center gap-2 ${className ?? ""}`}
			onPress={() => openComposer()}
		>
			<Icon color={page} name={{ android: "add", ios: "plus" }} size={17} />
			<AppText color="background" variant="callout" weight="semibold">
				{COPY.make}
			</AppText>
		</GlassButton>
	);
}

/** A card that says what this is: for Explore, where it sits among library doors. */
export function MakeCard() {
	const [a, b] = useTokenColors(["browse-music", "accent"]);
	const ink = useTokenColor("foreground");
	return (
		<PressScale card className="mx-4" onPress={() => openComposer()}>
			<LinearGradient
				className="flex-row items-center gap-3.5 rounded-card border-continuous p-4"
				colors={[a, b]}
				end={{ x: 1, y: 1 }}
				start={{ x: 0, y: 0 }}
			>
				<View className="h-12 w-12 items-center justify-center rounded-full bg-background/30">
					<Icon
						color={ink}
						name={{ android: "music_note_add", ios: "music.note.list" }}
						size={22}
					/>
				</View>
				<View className="flex-1 gap-0.5">
					<AppText variant="headline" weight="bold">
						{COPY.make}
					</AppText>
					<AppText color="foreground" variant="footnote">
						{COPY.makeBody}
					</AppText>
				</View>
				<Icon
					color={ink}
					name={{ android: "chevron_right", ios: "chevron.right" }}
					size={16}
				/>
			</LinearGradient>
		</PressScale>
	);
}
