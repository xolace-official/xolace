import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { COPY } from "../copy";
import { DeleteDialog } from "../header/connect-chrome";
import { ChatsList } from "../list/chats-list";
import { ListSkeleton } from "../list/list-skeleton";
import { useArchivedScreen } from "./archived-data";

const BOTTOM = 40;

/** Under the rows: their bones while they load, or that there are none. */
function Footer({ shown }: { shown: number | undefined }) {
	if (shown === undefined) {
		return <ListSkeleton label={COPY.loading.archived} />;
	}
	return shown === 0 ? (
		<EmptyState
			art="trunk"
			body={COPY.archived.emptyBody}
			className="py-10"
			title={COPY.archived.emptyTitle}
		/>
	) : null;
}

export function ArchivedScreen() {
	const { state, actions, deleting } = useArchivedScreen();
	const { rows } = state;

	return (
		<>
			<ChatsList
				actions={actions}
				bottom={BOTTOM}
				footer={<Footer shown={rows?.length} />}
				header={
					<View className="px-4 pt-2 pb-3">
						{rows?.length ? (
							<AppText color="muted" variant="footnote">
								{COPY.archived.hint}
							</AppText>
						) : null}
					</View>
				}
				rows={rows ?? []}
			/>
			<DeleteDialog deleting={deleting} />
		</>
	);
}
