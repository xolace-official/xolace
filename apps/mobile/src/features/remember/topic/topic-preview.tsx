import { ActivityIndicator, View } from "react-native";
import {
	Footnote,
	Rows,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { Action } from "@/features/remember/list/action";
import { chosenOf, confirmLabelOf } from "@/features/remember/remember-model";
import { useTopicScreen } from "@/features/remember/topic/topic-data";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";

const CHECK: IconName = { android: "check", ios: "checkmark" };

/**
 * What a topic covers, before anything happens: each item ticked, to untick what should
 * stay, and the one button that forgets exactly the ticked ones.
 */
export function TopicPreview() {
	const { state, actions } = useTopicScreen();
	const accent = useTokenColor("accent-foreground");
	const preview = state.preview;
	if (preview === null) {
		return null;
	}
	if (preview === undefined) {
		return (
			<Loading className="pt-10">
				<ActivityIndicator testID="topic-loading" />
			</Loading>
		);
	}
	if (!preview.topic) {
		return <Footnote>{C.topic.nothingNamed}</Footnote>;
	}
	const chosen = chosenOf(preview.items, state.unticked).length;
	return (
		<View className="mt-7" testID="topic-preview-list">
			<SectionTitle>{C.topic.named(preview.topic)}</SectionTitle>
			{preview.items.length === 0 ? (
				<Footnote>{C.topic.nothing}</Footnote>
			) : (
				<SettingsCard>
					<Rows>
						{preview.items.map((item, n) => {
							const ticked = !state.unticked.has(item.id);
							return (
								<PressScale
									accessibilityLabel={C.a11y.chosen(item.text, ticked)}
									accessibilityRole="checkbox"
									accessibilityState={{ checked: ticked }}
									className="flex-row items-start gap-3 px-4 py-3"
									key={item.id}
									onPress={() => actions.toggle(item.id)}
									scaleTo={1}
									testID={`topic-item-${n}`}
								>
									<View
										className={cn(
											"mt-0.5 size-5.5 items-center justify-center rounded-full border-continuous",
											ticked ? "bg-accent" : "border border-foreground/25"
										)}
									>
										{ticked ? (
											<Icon color={accent} name={CHECK} size={12} />
										) : null}
									</View>
									<View className="flex-1">
										<AppText
											className={cn(
												"text-[16px] leading-[22px]",
												!ticked && "text-foreground/50"
											)}
											variant="body"
										>
											{item.text}
										</AppText>
										<AppText
											className="mt-1 text-[12.5px] text-foreground/50 leading-4"
											variant="footnote"
										>
											{item.markLabel}
										</AppText>
									</View>
								</PressScale>
							);
						})}
					</Rows>
				</SettingsCard>
			)}
			{preview.items.length > 0 ? <Footnote>{C.topic.untick}</Footnote> : null}
			<Footnote>
				{chosen > 0
					? `${C.topic.never(preview.topic)} ${C.topic.undo}`
					: C.topic.never(preview.topic)}
			</Footnote>
			<View className="mt-4 flex-row px-5">
				<Action
					disabled={state.busy}
					label={confirmLabelOf(chosen)}
					onPress={actions.confirm}
					testID="topic-confirm"
					tone="danger"
				/>
			</View>
		</View>
	);
}
