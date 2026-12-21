// PROTOTYPE (throwaway, #1271). What every part reads: the fake thread, the variant,
// the long-press target, the quote highlight and the iMessage time-reveal drag.
import type { TextFieldRef } from "@expo/ui/swift-ui";
import { createContext, type ReactNode, type RefObject, use } from "react";
import type { SharedValue } from "react-native-reanimated";
import type { ProtoMessage } from "./proto-model";
import type { ProtoThread, Variant } from "./use-proto-thread";

export interface Frame {
	height: number;
	width: number;
	x: number;
	y: number;
}

/** D's hold-and-slide: the bubble's held finger, reported to whichever menu is open. */
export interface Pointer {
	end: () => void;
	move: (x: number, y: number) => void;
}

/** The iOS composer's SwiftUI field holds its own text; fills from outside go through this. */
export type FieldHandle = TextFieldRef;

export interface ProtoCtx {
	field: RefObject<FieldHandle | null>;
	highlight: string | null;
	jumpTo: (id: string) => void;
	mountedAt: number;
	openMenu: (m: ProtoMessage, frame: Frame) => void;
	pointer: RefObject<Pointer | null>;
	reduced: boolean;
	reveal: SharedValue<number>;
	thread: ProtoThread;
	variant: Variant;
}

const Ctx = createContext<ProtoCtx | null>(null);

export function ProtoProvider({
	value,
	children,
}: {
	value: ProtoCtx;
	children: ReactNode;
}) {
	return <Ctx value={value}>{children}</Ctx>;
}

export function useProto(): ProtoCtx {
	const v = use(Ctx);
	if (!v) {
		throw new Error("useProto outside ProtoProvider");
	}
	return v;
}

export const REACTIONS = ["❤️", "👍", "😂", "😮", "😢", "🙏"] as const;
