import { Stack } from "expo-router";
import { ActivityIndicator, FlatList, TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { useScheme } from "@/design/scheme";
import { useHeaderOptions } from "@/lib/header-options";
import { MAKE_KIT } from "../copy";
import { useMakeKitScreen } from "../make-data";
import type { AddableContent } from "../new-items";
import { KindIcon } from "./kind-icon";
import type { ContentRow } from "./use-content";

const COPY = MAKE_KIT.content;

export interface ContentSheetProps {
	kind: AddableContent;
	/** More of their pieces; nothing for the rest, which come whole. */
	loadMore: () => void;
	/** Undefined while they load. */
	rows: ContentRow[] | undefined;
	search: string;
	setSearch: (words: string) => void;
}

/** Their pieces: what it means to add one, and making one for this kit (#1239). */
function PieceHeader() {
	const { actions } = useMakeKitScreen();
	return (
		<>
			<AppText color="muted" variant="footnote">
				{COPY.pieceLine}
			</AppText>
			<GlassButton
				accessibilityRole="button"
				className="h-11 items-center justify-center"
				fill="accent"
				onPress={actions.makePiece}
				testID="make-kit-make-piece"
			>
				<AppText color="accentForeground" variant="callout" weight="semibold">
					{MAKE_KIT.makePiece}
				</AppText>
			</GlassButton>
		</>
	);
}

/** What the sheet says with nothing in it. */
function emptyLine(kind: AddableContent, search: string): string {
	if (kind === "piece") {
		return COPY.noPieces;
	}
	return search === "" ? COPY.empty : COPY.none;
}

/** The page sheet of exercises, Lantern reads, specialties or their pieces to add one from. */
export function ContentSheet({
	kind,
	loadMore,
	rows,
	search,
	setSearch,
}: ContentSheetProps) {
	const { actions } = useMakeKitScreen();
	const scheme = useScheme();
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen
				options={{ ...useHeaderOptions("small"), title: COPY[kind] }}
			/>
			<Stack.Toolbar placement="left">
				<Stack.Toolbar.Button onPress={actions.leaveSheet}>
					{MAKE_KIT.item.cancel}
				</Stack.Toolbar.Button>
			</Stack.Toolbar>
			<FlatList
				contentContainerClassName="px-gutter pt-4 pb-safe-offset-8"
				contentInsetAdjustmentBehavior="automatic"
				data={rows ?? []}
				keyboardDismissMode="on-drag"
				keyboardShouldPersistTaps="handled"
				keyExtractor={(row) => row.key}
				ListEmptyComponent={
					rows ? (
						<AppText center className="py-10" color="muted" variant="callout">
							{emptyLine(kind, search)}
						</AppText>
					) : (
						<View className="items-center py-10">
							<Loading>
								<ActivityIndicator />
							</Loading>
						</View>
					)
				}
				ListHeaderComponent={
					<View className="gap-3 pb-2">
						{kind === "read" ? (
							<TextInput
								accessibilityLabel={COPY.search}
								className="min-h-12 rounded-row border border-separator bg-surface px-4 font-normal text-[17px] text-foreground"
								keyboardAppearance={scheme}
								onChangeText={setSearch}
								placeholder={COPY.search}
								placeholderTextColorClassName="accent-subtle"
								returnKeyType="search"
								value={search}
							/>
						) : null}
						{kind === "piece" ? <PieceHeader /> : null}
						{kind === "xolacer" ? (
							<AppText color="muted" variant="footnote">
								{COPY.xolacerLine}
							</AppText>
						) : null}
					</View>
				}
				onEndReached={loadMore}
				renderItem={({ index, item }) => (
					<PressScale
						accessibilityLabel={[item.name, item.line]
							.filter(Boolean)
							.join(". ")}
						accessibilityRole="button"
						accessibilityState={{ disabled: item.notReady === true }}
						className="flex-row items-center gap-3 py-3"
						disabled={item.notReady}
						onPress={() =>
							actions.addContent(kind, {
								key: item.key,
								name: item.title ?? item.name,
							})
						}
						testID={`make-kit-content-${index}`}
					>
						<KindIcon item={{ kind }} />
						<View className="flex-1">
							<AppText variant="callout" weight="semibold">
								{item.name}
							</AppText>
							{item.line ? (
								<AppText color="muted" variant="footnote">
									{item.line}
								</AppText>
							) : null}
						</View>
					</PressScale>
				)}
				testID="make-kit-content"
			/>
		</View>
	);
}
