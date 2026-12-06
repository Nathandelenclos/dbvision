import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Table2Icon } from "lucide-react";
import {
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "../../components/ui/command.tsx";
import { useTheme } from "../../lib/theme.ts";
import { useDemoMode } from "../demo/index.ts";
import { structureQuery } from "../structure/index.ts";
import { themeChoices } from "./ActivityBar.tsx";
import {
	accountLink,
	applicationLinks,
	availableLinks,
	workbenchLinks,
} from "./navigation.ts";
import { tableHref } from "./tabs.ts";

function TableCommands({
	userId,
	connectionId,
	select,
}: {
	userId: string;
	connectionId: string;
	select: (href: string) => void;
}) {
	// The palette only mounts this while open. On a phone the explorer is closed,
	// so nothing else has loaded the catalog; the shared query is cached after that.
	const structure = useQuery(structureQuery(userId, connectionId));
	if (!structure.data?.schemas.some(({ tables }) => tables.length > 0))
		return null;
	return (
		<CommandGroup heading="Tables">
			{structure.data.schemas.flatMap(({ name: schema, tables }) =>
				tables.map(({ name: table }) => {
					const href = tableHref(connectionId, schema, table);
					return (
						<CommandItem
							key={href}
							value={href}
							keywords={[schema, table]}
							onSelect={() => select(href)}
						>
							<Table2Icon aria-hidden="true" />
							<span className="min-w-0 wrap-anywhere">
								{schema}.{table}
							</span>
						</CommandItem>
					);
				}),
			)}
		</CommandGroup>
	);
}

export function CommandPalette({
	userId,
	connectionId,
	open,
	setOpen,
	restoreFocus,
	signOut,
	toggleExplorer,
}: {
	userId: string;
	connectionId?: string;
	open: boolean;
	setOpen: (open: boolean) => void;
	restoreFocus: () => void;
	signOut: () => void;
	toggleExplorer: () => void;
}) {
	const navigate = useNavigate();
	const { setPreference } = useTheme();
	const demo = useDemoMode();
	const select = (href: string) => {
		setOpen(false);
		void navigate({ href });
	};

	return (
		<CommandDialog
			title="Command palette"
			description="Search views, tables, and actions. Use the arrow keys to select a result."
			open={open}
			onOpenChange={setOpen}
			onCloseAutoFocus={(event) => {
				event.preventDefault();
				restoreFocus();
			}}
		>
			<CommandInput placeholder="Search views, tables, and actions…" />
			<CommandList label="Available commands">
				<CommandGroup heading="Views">
					{[
						...workbenchLinks(connectionId, undefined, demo),
						...availableLinks(applicationLinks, demo),
						accountLink,
					].map(
						({ label, href, icon: Icon }) =>
							href && (
								<CommandItem
									key={href}
									value={label}
									onSelect={() => select(href)}
								>
									<Icon aria-hidden="true" />
									{label}
								</CommandItem>
							),
					)}
				</CommandGroup>
				{connectionId && (
					<TableCommands
						userId={userId}
						connectionId={connectionId}
						select={select}
					/>
				)}
				<CommandGroup heading="Actions">
					<CommandItem
						onSelect={() => {
							setOpen(false);
							toggleExplorer();
						}}
					>
						Toggle explorer
					</CommandItem>
					{themeChoices.map(({ label, value }) => (
						<CommandItem
							key={value}
							onSelect={() => {
								setPreference(value);
								setOpen(false);
							}}
						>
							{label}
						</CommandItem>
					))}
					<CommandItem
						onSelect={() => {
							setOpen(false);
							signOut();
						}}
					>
						Sign out
					</CommandItem>
				</CommandGroup>
			</CommandList>
			<CommandEmpty>No matching commands or tables.</CommandEmpty>
		</CommandDialog>
	);
}
