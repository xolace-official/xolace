"use client";

import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useState } from "react";
import { KitHeader } from "../kit-header";
import { toEntry } from "./entry-args";
import { EntryForm } from "./entry-form";
import { blankKit } from "./entry-model";

/** `/kits/new`: a partner or team kit, entered for another admin to approve (#1246). */
export function NewKitScreen() {
	const enter = useMutation(api.admin.kitEntry.enter);
	const [initial] = useState(blankKit);
	return (
		<>
			<KitHeader from={{ href: "/kits", label: "Kits" }} title="New kit" />
			<EntryForm
				fixed={false}
				initial={initial}
				onSend={(draft) => enter({ ...toEntry(draft), needs: draft.needs })}
			/>
		</>
	);
}
