import type { ComponentType } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { Icon, type IconName } from "@/components/shared/icon";
import { Loading } from "@/components/shared/loading";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import { useTokenColor } from "@/lib/use-token-color";
import { Against } from "../against";
import { offIn } from "../chat-model";
import { COPY } from "../copy";
import { OffPage } from "../off-page";
import { ASKING } from "./copy";
import { Face } from "./face";
import { PageFooter } from "./page-footer";
import type { PageView } from "./page-model";
import { SheetHeader } from "./sheet-header";
import { useXolacerScreen } from "./xolacer-data";

const TEXT = ASKING.page;
const FACE = 96;
const GUTTER = 16;
const PERSON = { android: "person", ios: "person" } as const;
const LOCK = { android: "lock", ios: "lock" } as const;

/** Another feature's part of the page, which the route brings in. */
export type Kits = ComponentType<{ gutter: number; profileId: PageView["id"] }>;

/** One Xolacer, with the one thing that can be done about them pinned under it. */
export function XolacerScreen({ Kits }: { Kits?: Kits }) {
	const { actions, state } = useXolacerScreen();
	// The title says when Xolace can't be reached, in place of the app's banner.
	useClaimOfflineMessage();
	const ready = state.phase === "ready" ? state : undefined;
	const off = offIn(state);
	return (
		<>
			<SheetHeader
				onDone={actions.close}
				onHelp={actions.openHelp}
				title={ready?.needs ? COPY.connecting : ""}
			/>
			{off ? (
				<OffPage
					off={off}
					onEmail={actions.emailSupport}
					onHelp={actions.openHelp}
				/>
			) : (
				<View className="flex-1 bg-background">
					<ScrollView
						className="flex-1"
						contentContainerClassName="gap-6 px-gutter pt-2 pb-8"
						contentInsetAdjustmentBehavior="automatic"
					>
						{ready ? (
							<>
								<About view={ready.view} />
								{Kits ? (
									<Kits gutter={GUTTER} profileId={ready.view.id} />
								) : null}
								{ready.footer.kind === "self" ? null : (
									<Against
										blocking={ready.blocking}
										busy={ready.sending}
										name={ready.view.name}
										needs={ready.needs}
										onBlock={actions.block}
										onReport={actions.report}
									/>
								)}
							</>
						) : null}
						{state.phase === "gone" ? (
							<EmptyState
								action={{
									label: ASKING.refused.ways.others,
									onPress: () => actions.take("others"),
								}}
								body={TEXT.gone.body}
								className="pt-24"
								title={TEXT.gone.title}
							/>
						) : null}
						{state.phase === "loading" ? (
							<Loading className="pt-16">
								<ActivityIndicator
									accessibilityLabel={TEXT.loading}
									className="pt-24"
								/>
							</Loading>
						) : null}
					</ScrollView>
					{ready ? <PageFooter {...ready} /> : null}
				</View>
			)}
		</>
	);
}

function About({ view }: { view: PageView }) {
	const { bio, here, line, name, photoUrl, since, spokenLine, tags } = view;
	return (
		<View className="items-center gap-5">
			<View className="items-center gap-3">
				<Face here={here} name={name} photoUrl={photoUrl} size={FACE} />
				<View className="items-center gap-1">
					<AppText accessibilityRole="header" center variant="title">
						{name}
					</AppText>
					<AppText
						accessibilityLabel={spokenLine}
						center
						color="muted"
						variant="callout"
					>
						{line}
					</AppText>
				</View>
			</View>
			{tags.length > 0 ? (
				<View
					accessibilityLabel={tags.join(", ")}
					accessible
					className="flex-row flex-wrap justify-center gap-2"
				>
					{tags.map((tag) => (
						<View
							className="rounded-full bg-surface-secondary px-3 py-1.5"
							key={tag}
						>
							<AppText variant="detail">{tag}</AppText>
						</View>
					))}
				</View>
			) : null}
			{bio ? (
				<AppText center className="px-2" variant="quote">
					“{bio}”
				</AppText>
			) : null}
			<View className="gap-3 self-stretch rounded-card border border-separator bg-surface p-4">
				<Fact icon={PERSON} text={view.who} />
				<Fact icon={LOCK} text={TEXT.privacy} />
			</View>
			<AppText center color="muted" variant="caption">
				{since}
			</AppText>
		</View>
	);
}

function Fact({ icon, text }: { icon: IconName; text: string }) {
	const muted = useTokenColor("muted");
	return (
		<View className="flex-row gap-3">
			<View className="w-6 items-center pt-0.5">
				<Icon color={muted} name={icon} size={17} />
			</View>
			<AppText className="flex-1" color="muted" variant="callout">
				{text}
			</AppText>
		</View>
	);
}
