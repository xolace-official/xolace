import { ListenCard } from "@/features/intake/v2/cards/listen-card";
import { type MicFailure, useListenTake } from "@/lib/speech/use-listen-take";

interface Props {
	onDone: (transcript: string) => void;
	onUnavailable: (reason: MicFailure) => void;
}

/** A live take: it starts as the card comes up and stops when the card goes. */
export function TakeCard(props: Props) {
	return <ListenCard take={useListenTake({ ...props, levels: true })} />;
}
