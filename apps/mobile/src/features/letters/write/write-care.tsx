import { CareSheet } from "@/components/shared/care-sheet";
import { LETTERS } from "../copy";

/** The care sheet with letters' words (pieces has its own, #999). */
export function WriteCare(props: {
	open: boolean;
	reduced: boolean;
	onClose: () => void;
	onLeave?: () => void;
}) {
	return <CareSheet copy={LETTERS.care} from="letter" {...props} />;
}
