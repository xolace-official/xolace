// PROTOTYPE (throwaway, #1271). Android and iOS < 26 draw the React Native row;
// composer-row.ios.tsx draws the SwiftUI one on iOS.
import { ComposerRow as RnRow } from "./composer-row-rn";

export function ComposerRow(props: { canSend: boolean; onSend: () => void }) {
	return <RnRow {...props} />;
}
