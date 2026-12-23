import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@xolace/ui/components/breadcrumb";
import type { Route } from "next";
import Link from "next/link";
import {
	PageHeader,
	PageHeaderBreadcrumbs,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

/** The head of one kit's page: the list it came from, then its name. */
export function KitHeader({
	from,
	title,
}: {
	from: { href: Route; label: string };
	title: string;
}) {
	return (
		<PageHeader>
			<PageHeaderBreadcrumbs>
				<Breadcrumb>
					<BreadcrumbList>
						<BreadcrumbItem>
							<BreadcrumbLink render={<Link href={from.href} />}>
								{from.label}
							</BreadcrumbLink>
						</BreadcrumbItem>
						<BreadcrumbSeparator />
						<BreadcrumbItem>
							<BreadcrumbPage>{title}</BreadcrumbPage>
						</BreadcrumbItem>
					</BreadcrumbList>
				</Breadcrumb>
			</PageHeaderBreadcrumbs>
			<PageHeaderHeading>
				<PageHeaderTitle>{title}</PageHeaderTitle>
			</PageHeaderHeading>
		</PageHeader>
	);
}
