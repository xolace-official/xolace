import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { Lined } from "../lined";
import { useChatListScreen } from "./chat-list-data";

/** Something to know or do, above the chats for as long as it is true. */
export interface Notice {
	body: string;
	/** What a tap does, to a screen reader, where the title doesn't say. */
	hint?: string;
	icon: IconName;
	/** Absent while a tap can do nothing. */
	onPress?: () => void;
	title: string;
}

const SET_UP = {
	android: "person_add",
	ios: "person.crop.circle.badge.plus",
} as const;
const PAUSED = { android: "bedtime", ios: "moon.zzz" } as const;
const CHEVRON = { android: "chevron_right", ios: "chevron.right" } as const;

/** The Xolacer's own come first, then `others`, from the features that own them. */
export function Notices({ others }: { others: Notice[] }) {
	const { actions, state } = useChatListScreen();
	const { needs, xolacer } = state;
	return (
		<>
			{xolacer && !xolacer.published ? (
				<NoticeRow
					notice={{
						...COPY.xolacer.setUp,
						icon: SET_UP,
						onPress: actions.setUpProfile,
					}}
				/>
			) : null}
			{xolacer?.published && xolacer.paused ? (
				<NoticeRow
					notice={{
						...COPY.xolacer.paused,
						body: needs ?? COPY.xolacer.paused.body,
						icon: PAUSED,
						// Others see it, so it never looks done before the server has it.
						onPress: needs ? undefined : () => actions.setPaused(false),
					}}
				/>
			) : null}
			{others.map((notice) => (
				<NoticeRow key={notice.title} notice={notice} />
			))}
		</>
	);
}

function NoticeRow({ notice }: { notice: Notice }) {
	const accent = useTokenColor("accent-ink");
	const subtle = useTokenColor("subtle");
	return (
		<PressScale
			accessibilityHint={notice.onPress && notice.hint}
			accessibilityLabel={`${notice.title}. ${notice.body}`}
			card
			className={cn(
				"flex-row items-center gap-3 pl-4",
				!notice.onPress && "opacity-60"
			)}
			disabled={!notice.onPress}
			onPress={notice.onPress}
			testID="notice-row"
		>
			<View className="size-13 items-center justify-center rounded-full bg-accent-wash">
				<Icon color={accent} name={notice.icon} size={22} />
			</View>
			<Lined>
				<View className="flex-row items-center gap-2">
					<View className="flex-1 gap-0.5">
						<AppText variant="subhead" weight="semibold">
							{notice.title}
						</AppText>
						<AppText color="muted" variant="detail">
							{notice.body}
						</AppText>
					</View>
					{notice.onPress ? (
						<Icon color={subtle} name={CHEVRON} size={13} weight="semibold" />
					) : null}
				</View>
			</Lined>
		</PressScale>
	);
}
