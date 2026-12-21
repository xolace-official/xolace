import { useLocalSearchParams } from "expo-router";
import { ArchivedData } from "@/features/connect/archived/archived-data";
import { ArchivedScreen } from "@/features/connect/archived/archived-screen";

// PROTOTYPE (#1275): the Connect prototype's archived list, dev builds only.
const Proto = __DEV__
	? (require("@/features/connect/proto/proto-connect-screen") as typeof import("@/features/connect/proto/proto-connect-screen"))
	: null;

export default function ArchivedRoute() {
	const { variant } = useLocalSearchParams<{ variant?: string }>();
	const proto = Proto?.asVariant(variant) ?? null;
	if (Proto && proto) {
		return <Proto.ProtoArchived variant={proto} />;
	}
	return (
		<ArchivedData>
			<ArchivedScreen />
		</ArchivedData>
	);
}
