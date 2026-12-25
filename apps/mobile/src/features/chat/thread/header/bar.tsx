import { SolidBar, SolidName } from "./solid-bar";

/** `bar.ios.tsx` draws these in Liquid Glass where the phone has it. */
export function Bar() {
	return <SolidBar />;
}

export function NamePill(props: { name: string }) {
	return <SolidName {...props} />;
}
