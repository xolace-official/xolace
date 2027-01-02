import { Stack } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import {
	Footnote,
	Rows,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { EmptyState } from "@/components/shared/empty-state";
import { Loading } from "@/components/shared/loading";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { DoNotRecordRows } from "@/features/remember/list/do-not-record-rows";
import { ForgetTopicRow } from "@/features/remember/list/forget-topic-row";
import { ForgottenRows } from "@/features/remember/list/forgotten-rows";
import { ItemRow } from "@/features/remember/list/item-row";
import { MoreRow } from "@/features/remember/list/more-row";
import { useRememberScreen } from "@/features/remember/remember-data";
import { useHeaderOptions } from "@/lib/header-options";
import { KeyboardForm } from "@/lib/keyboard/keyboard-form";

/** Save and Cancel, under the words being corrected. */
const CORRECT_BUTTONS = 72;

/**
 * What Xolace remembers (#1080): the memory items it keeps, grouped, each marked as theirs or
 * a guess, a page at a time (Show more reads the next). A tap opens a row's actions; forgets wait at the bottom for seven days to undo.
 * Below them: Forget a topic, and the do-not-record list (#1081).
 * Loading waits on `<Loading>`, which says so once Xolace can't be reached.
 */
export function RememberScreen() {
	const { state, actions } = useRememberScreen();
	const { list } = state;
	// The small title: the large one cuts the screen's name short on a phone.
	const header = useHeaderOptions("small");
	return (
		<>
			<Stack.Screen
				options={{ ...header, headerShown: true, title: C.title }}
			/>
			{list === undefined ? (
				<Loading className="flex-1 justify-center">
					<ActivityIndicator className="flex-1" testID="remember-loading" />
				</Loading>
			) : (
				<KeyboardForm
					className="bg-background"
					contentClassName="pt-1 pb-10"
					testID="remember-screen"
					underField={CORRECT_BUTTONS}
				>
					{list.personalMemory ? null : (
						<EmptyState
							action={{ label: C.memoryOff.open, onPress: actions.openPrivacy }}
							body={C.memoryOff.body}
							className="pt-24"
							title={C.memoryOff.title}
						/>
					)}
					{list.personalMemory &&
					list.sections.length === 0 &&
					list.more === "done" ? (
						<EmptyState
							art="keepsake"
							body={C.empty.body}
							className="pt-16"
							title={C.empty.title}
						/>
					) : null}
					{list.sections.length > 0 ? <Footnote>{C.note}</Footnote> : null}
					{list.sections.map((section) => (
						<View className="mt-7" key={section.group}>
							<SectionTitle>{section.title}</SectionTitle>
							<SettingsCard>
								<Rows>
									{section.rows.map((row, n) => (
										<ItemRow
											key={row.id}
											row={row}
											testID={`remember-item-${section.group}-${n}`}
										/>
									))}
								</Rows>
							</SettingsCard>
						</View>
					))}
					{list.personalMemory ? <MoreRow more={list.more} /> : null}
					{list.personalMemory ? <ForgetTopicRow /> : null}
					<ForgottenRows rows={list.forgotten} />
					<DoNotRecordRows rows={list.doNotRecord} />
				</KeyboardForm>
			)}
		</>
	);
}
