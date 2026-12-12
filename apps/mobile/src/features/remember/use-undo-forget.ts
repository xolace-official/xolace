import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { toast } from "@/components/shared/toast";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import type { ForgetId } from "@/features/remember/remember-model";

/**
 * Undo a forget and say how it went: back, or too late. A failure is thrown for the caller
 * to say, so it is never mistaken for too late.
 */
export function useUndoForget(): (forgetId: ForgetId) => Promise<void> {
	const undoForget = useMutation(api.memory.remember.undoForget);
	return async (forgetId) => {
		const back = await undoForget({ forgetId });
		toast(back ? C.toast.undone : C.toast.tooLate, {
			variant: back ? "success" : "warning",
		});
	};
}
