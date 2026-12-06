import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NativeSelect } from "./native-select.tsx";

afterEach(cleanup);

it("is a labelled combobox that reports the chosen option", () => {
	const onChange = vi.fn();
	render(
		<>
			<label htmlFor="ssl">SSL mode</label>
			<NativeSelect id="ssl" defaultValue="disable" onChange={onChange}>
				<option value="disable">Disable</option>
				<option value="require">Require encryption</option>
			</NativeSelect>
		</>,
	);
	const select = screen.getByRole<HTMLSelectElement>("combobox", {
		name: "SSL mode",
	});
	expect(select.value).toBe("disable");

	fireEvent.change(select, { target: { value: "require" } });

	expect(onChange).toHaveBeenCalledOnce();
	expect(select.value).toBe("require");
});

it("keeps the invalid and disabled states on the control", () => {
	render(
		<NativeSelect aria-label="Engine" aria-invalid disabled>
			<option>PostgreSQL</option>
		</NativeSelect>,
	);
	const select = screen.getByRole("combobox", { name: "Engine" });
	expect(select.getAttribute("aria-invalid")).toBe("true");
	expect((select as HTMLSelectElement).disabled).toBe(true);
});
