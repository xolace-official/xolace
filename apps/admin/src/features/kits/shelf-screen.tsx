"use client";

import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { runAction } from "@/features/content/run-action";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { NeedsCard } from "./needs-card";
import { OrderCard } from "./order-card";
import { SeasonCard } from "./season-card";
import { SectionCard } from "./section-card";

/** `/kits/shelf` (#1237): what the app's shelf shows and in what order. */
export function ShelfScreen() {
	const { isAuthenticated } = useConvexAuth();
	const shelf = useQuery(api.admin.kitShelf.get, isAuthenticated ? {} : "skip");
	const setOrder = useMutation(api.admin.kitShelf.setOrder);
	const setSeasonPick = useMutation(api.admin.kitShelf.setSeasonPick);
	const setSection = useMutation(api.admin.kitShelf.setSection);
	const retagKit = useMutation(api.admin.kitShelf.retagKit);
	const addNeed = useMutation(api.admin.kitShelf.addNeed);
	const updateNeed = useMutation(api.admin.kitShelf.updateNeed);
	const setNeedOrder = useMutation(api.admin.kitShelf.setNeedOrder);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Shelf</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Support kits as people browse them in Explore. You set the order;
					nothing is sorted by what fits a person. A kit's words are its maker's
					and can't be changed here.
				</PageHeaderDescription>
			</PageHeader>

			{shelf === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the shelf…
				</div>
			) : (
				<div className="grid max-w-3xl gap-8">
					<SectionCard
						onSave={(section) =>
							runAction(() => setSection(section), "Explore's section is saved")
						}
						section={shelf.section}
					/>
					<SeasonCard
						onSave={(ids) =>
							runAction(
								() => setSeasonPick({ kitIds: ids as Id<"kits">[] }),
								"The season's pick is saved"
							)
						}
						shelf={shelf}
					/>
					<OrderCard
						change={shelf.orderChange}
						kits={shelf.kits}
						needs={shelf.needs}
						onRetag={(kit, needs) =>
							runAction(
								() => retagKit({ kitId: kit.id, needs }),
								`“${kit.name}” is under its new needs`
							)
						}
						onSave={(ids) =>
							runAction(
								() => setOrder({ kitIds: ids as Id<"kits">[] }),
								"The shelf is in its new order"
							)
						}
					/>
					<NeedsCard
						needs={shelf.needs}
						onAdd={(label, slug) =>
							runAction(
								() => addNeed({ label, slug }),
								`“${label}” is on the shelf`
							)
						}
						onOrder={(slugs) =>
							runAction(
								() => setNeedOrder({ slugs }),
								"The needs are in their new order"
							)
						}
						onRename={(need, label) =>
							runAction(
								() => updateNeed({ label, slug: need.slug }),
								`“${need.label}” is now “${label}”`
							)
						}
						onShow={(need, active) =>
							runAction(
								() => updateNeed({ active, slug: need.slug }),
								active
									? `“${need.label}” is on the shelf`
									: `“${need.label}” is hidden`
							)
						}
					/>
				</div>
			)}
		</>
	);
}
