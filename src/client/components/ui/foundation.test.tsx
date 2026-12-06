import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { toast } from "sonner";
import {
	afterEach,
	beforeEach,
	expect,
	onTestFinished,
	test,
	vi,
} from "vitest";
import { Badge } from "./badge.tsx";
import { Button } from "./button.tsx";
import {
	Command,
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	CommandShortcut,
} from "./command.tsx";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "./dialog.tsx";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "./dropdown-menu.tsx";
import { Kbd, KbdGroup } from "./kbd.tsx";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "./resizable.tsx";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
} from "./select.tsx";
import { Separator } from "./separator.tsx";
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "./sheet.tsx";
import { Skeleton } from "./skeleton.tsx";
import { Toaster } from "./sonner.tsx";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "./tooltip.tsx";

beforeEach(() => {
	// jsdom does not measure element sizes. The tests exercise interaction and semantics.
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe = vi.fn();
			unobserve = vi.fn();
			disconnect = vi.fn();
		},
	);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

test("confirmation focuses the safe action, restores trigger focus and only confirms explicitly", async () => {
	const confirm = vi.fn();
	render(
		<ConfirmDialog
			trigger={<Button>Delete connection</Button>}
			title="Delete Shop?"
			description="The database itself is unaffected."
			confirmLabel="Delete"
			onConfirm={confirm}
		/>,
	);
	const trigger = screen.getByRole("button", { name: "Delete connection" });
	fireEvent.click(trigger);
	const dialog = screen.getByRole("alertdialog", { name: "Delete Shop?" });
	expect(document.activeElement).toBe(
		within(dialog).getByRole("button", { name: "Cancel" }),
	);
	fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" });
	expect(screen.queryByRole("alertdialog")).toBeNull();
	await waitFor(() => expect(document.activeElement).toBe(trigger));
	expect(confirm).not.toHaveBeenCalled();

	fireEvent.click(trigger);
	fireEvent.click(screen.getByRole("button", { name: "Delete" }));
	expect(confirm).toHaveBeenCalledOnce();
	expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("a dialog is labelled, supports composition and returns focus on close", async () => {
	render(
		<Dialog>
			<DialogTrigger>Open details</DialogTrigger>
			<DialogContent showCloseButton={false}>
				<DialogHeader>
					<DialogTitle>Connection details</DialogTitle>
					<DialogDescription>Review the host and database.</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<DialogClose>Done</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>,
	);
	const trigger = screen.getByRole("button", { name: "Open details" });
	fireEvent.click(trigger);
	const dialog = screen.getByRole("dialog", {
		name: "Connection details",
		description: "Review the host and database.",
	});
	fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
	expect(screen.queryByRole("dialog")).toBeNull();
	await waitFor(() => expect(document.activeElement).toBe(trigger));
});

test("the command palette filters actions and runs the matching entry", () => {
	const descriptor = Object.getOwnPropertyDescriptor(
		Element.prototype,
		"scrollIntoView",
	);
	Object.defineProperty(Element.prototype, "scrollIntoView", {
		configurable: true,
		value: vi.fn(),
	});
	onTestFinished(() => {
		if (descriptor)
			Object.defineProperty(Element.prototype, "scrollIntoView", descriptor);
		else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
	});
	const onSelect = vi.fn();
	render(
		<CommandDialog open>
			<Command label="Find a command">
				<CommandInput />
				<CommandList>
					<CommandEmpty>No matches</CommandEmpty>
					<CommandGroup heading="Views">
						<CommandItem onSelect={onSelect}>
							Open SQL<CommandShortcut>S</CommandShortcut>
						</CommandItem>
					</CommandGroup>
					<CommandSeparator alwaysRender />
					<CommandItem>Open diagram</CommandItem>
				</CommandList>
			</Command>
		</CommandDialog>,
	);
	const input = screen.getByRole("combobox");
	fireEvent.change(input, { target: { value: "invalid" } });
	expect(screen.getByText("No matches")).toBeDefined();
	fireEvent.change(input, { target: { value: "sql" } });
	expect(screen.getAllByRole("option")).toHaveLength(1);
	fireEvent.click(screen.getByRole("option", { name: /Open SQL/ }));
	expect(onSelect).toHaveBeenCalledOnce();
});

test("a dropdown opens from the keyboard, exposes selection and dispatches an action", () => {
	const open = vi.fn();
	render(
		<DropdownMenu>
			<DropdownMenuTrigger>Actions</DropdownMenuTrigger>
			<DropdownMenuContent>
				<DropdownMenuLabel>View</DropdownMenuLabel>
				<DropdownMenuGroup>
					<DropdownMenuItem onSelect={open}>
						Open SQL<DropdownMenuShortcut>S</DropdownMenuShortcut>
					</DropdownMenuItem>
					<DropdownMenuCheckboxItem checked>
						Show schema
					</DropdownMenuCheckboxItem>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuRadioGroup value="table">
					<DropdownMenuRadioItem value="table">Table</DropdownMenuRadioItem>
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>,
	);
	fireEvent.keyDown(screen.getByRole("button", { name: "Actions" }), {
		key: "Enter",
	});
	expect(
		screen.getByRole("menuitemcheckbox", {
			name: "Show schema",
			checked: true,
		}),
	).toBeDefined();
	expect(
		screen.getByRole("menuitemradio", { name: "Table", checked: true }),
	).toBeDefined();
	fireEvent.click(screen.getByRole("menuitem", { name: /Open SQL/ }));
	expect(open).toHaveBeenCalledOnce();
	expect(screen.queryByRole("menu")).toBeNull();
});

test("select exposes the current value and keyboard choices", () => {
	const change = vi.fn();
	render(
		<Select defaultValue="light" onValueChange={change}>
			<SelectTrigger aria-label="Theme">
				<SelectValue />
			</SelectTrigger>
			<SelectContent position="popper">
				<SelectGroup>
					<SelectLabel>Appearance</SelectLabel>
					<SelectItem value="light">Light</SelectItem>
					<SelectSeparator />
					<SelectItem value="dark">Dark</SelectItem>
				</SelectGroup>
			</SelectContent>
		</Select>,
	);
	const trigger = screen.getByRole("combobox", { name: "Theme" });
	expect(trigger.textContent).toBe("Light");
	fireEvent.keyDown(trigger, { key: "ArrowDown" });
	const option = screen.getByRole("option", { name: "Dark" });
	fireEvent.keyDown(option, { key: "Enter" });
	expect(change).toHaveBeenCalledWith("dark");
	expect(trigger.textContent).toBe("Dark");
});

test("a sheet names its dialog and closes using its action", () => {
	render(
		<Sheet>
			<SheetTrigger>Open inspector</SheetTrigger>
			<SheetContent side="bottom">
				<SheetHeader>
					<SheetTitle>Row inspector</SheetTitle>
					<SheetDescription>Review all fields.</SheetDescription>
				</SheetHeader>
				<SheetFooter>
					<SheetClose>Done</SheetClose>
				</SheetFooter>
			</SheetContent>
		</Sheet>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Open inspector" }));
	const dialog = screen.getByRole("dialog", { name: "Row inspector" });
	fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
	expect(screen.queryByRole("dialog")).toBeNull();
});

test("a tooltip opens on keyboard focus and describes its trigger", async () => {
	render(
		<TooltipProvider>
			<Tooltip>
				<TooltipTrigger>History</TooltipTrigger>
				<TooltipContent>Previous queries</TooltipContent>
			</Tooltip>
		</TooltipProvider>,
	);
	const trigger = screen.getByRole("button", { name: "History" });
	fireEvent.focus(trigger);
	expect((await screen.findByRole("tooltip")).textContent).toBe(
		"Previous queries",
	);
	expect(trigger.getAttribute("aria-describedby")).toBe(
		screen.getByRole("tooltip").id,
	);
});

test("resizable panels render a named handle between both panes", () => {
	render(
		<ResizablePanelGroup orientation="horizontal">
			<ResizablePanel>Explorer</ResizablePanel>
			<ResizableHandle withHandle aria-label="Resize explorer" />
			<ResizablePanel>Query editor</ResizablePanel>
		</ResizablePanelGroup>,
	);
	const handle = screen.getByRole("separator", { name: "Resize explorer" });
	expect(handle.tabIndex).toBe(0);
	expect(handle.getAttribute("aria-orientation")).toBe("vertical");
	expect(screen.getByText("Explorer")).toBeDefined();
	expect(screen.getByText("Query editor")).toBeDefined();
});

test("badges, keyboard keys and separators preserve their semantics", () => {
	render(
		<>
			<Badge variant="outline" asChild>
				<a href="#details">Read only</a>
			</Badge>
			<KbdGroup>
				<Kbd>Ctrl</Kbd>
				<Kbd>K</Kbd>
			</KbdGroup>
			<Separator />
			<Separator decorative={false} orientation="vertical" />
			<div role="status" aria-label="Loading queries">
				<Skeleton aria-hidden />
			</div>
		</>,
	);
	expect(
		screen.getByRole("link", { name: "Read only" }).getAttribute("href"),
	).toBe("#details");
	expect(screen.getByText("Ctrl").tagName).toBe("KBD");
	expect(screen.getByRole("separator").getAttribute("aria-orientation")).toBe(
		"vertical",
	);
	expect(
		screen
			.getByRole("status", { name: "Loading queries" })
			.firstElementChild?.getAttribute("aria-hidden"),
	).toBe("true");
});

test("the toaster announces an action result", async () => {
	render(<Toaster theme="dark" />);
	toast.success("Connection saved");
	expect(await screen.findByText("Connection saved")).toBeDefined();
	expect(
		screen
			.getByRole("region", { name: /notifications/i })
			.getAttribute("aria-live"),
	).toBe("polite");
});
