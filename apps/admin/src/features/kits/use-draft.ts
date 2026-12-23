"use client";

import { useState } from "react";

/**
 * Edits kept here until they're saved. The draft goes once the save lands, so
 * the list shows the server's again; a save that failed keeps it, and so does a
 * change made while saving.
 */
export function useDraft(save: (ids: string[]) => Promise<boolean>) {
	const [draft, setDraft] = useState<string[] | null>(null);
	const [saving, setSaving] = useState(false);
	return {
		draft,
		reset: () => setDraft(null),
		save: async (ids: string[]) => {
			setSaving(true);
			if (await save(ids)) {
				setDraft((now) => (now === draft ? null : now));
			}
			setSaving(false);
		},
		saving,
		setDraft,
	};
}
