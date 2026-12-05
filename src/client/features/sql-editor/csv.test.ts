import { expect, it } from "vitest";
import { toCsv } from "./csv.ts";

it("preserves duplicate headers and escapes fields with RFC 4180 delimiters", () => {
	const columns = ["id", "id", 'a"b', "c,d", "e\rf", "g\nh"].map((name) => ({
		name,
		kind: "text" as const,
	}));
	expect(toCsv(columns, [["a,b", 'a"b', "a\rb", "a\nb", null, ""]])).toBe(
		'id,id,"a""b","c,d","e\rf","g\nh"\r\n"a,b","a""b","a\rb","a\nb",,""\r\n',
	);
});

it.each(["=", "+", "-", "@", "\t", "\r", "\n", "＝", "＋", "－", "＠"])(
	"neutralizes a formula prefix in both headers and values (%j)",
	(prefix) => {
		const cell = `${prefix}1,2`;
		const escaped = `"'${cell}"`;
		expect(toCsv([{ name: cell, kind: "text" }], [[cell]])).toBe(
			`${escaped}\r\n${escaped}\r\n`,
		);
	},
);

it.each([-42, -1.5, "-42", "-1.5", "-1.5e3", "-.5e+2", "-9007199254740993"])(
	"preserves the numeric value %j",
	(value) => {
		expect(toCsv([{ name: "-42", kind: "decimal" }], [[value]])).toBe(
			`'-42\r\n${value}\r\n`,
		);
	},
);

it.each(["-1+2", "-0x10", "-42\t", "+42"])(
	"keeps formula protection for the text value %j",
	(value) => {
		expect(toCsv([{ name: "value", kind: "text" }], [[value]])).toBe(
			`value\r\n'${value}\r\n`,
		);
	},
);

it("exports full text and JSON, ISO dates, and binary bytes in bytea format", () => {
	const note = "x".repeat(121);
	expect(
		toCsv(
			[
				{ name: "note", kind: "text" },
				{ name: "doc", kind: "json" },
				{ name: "created", kind: "date" },
				{ name: "payload", kind: "binary" },
			],
			[[note, { id: 1 }, "2026-12-05", "AAH/"]],
		),
	).toBe(
		`note,doc,created,payload\r\n${note},"{""id"":1}",2026-12-05,\\x0001ff\r\n`,
	);
});

it("decodes padded base64 only in binary columns and preserves zero-byte data", () => {
	expect(
		toCsv(
			[
				{ name: "payload", kind: "binary" },
				{ name: "text", kind: "text" },
			],
			[
				["/w==", "/w=="],
				["", ""],
			],
		),
	).toBe('payload,text\r\n\\xff,/w==\r\n\\x,""\r\n');
});

it.each(["=1+2", "\tYQ=="])(
	"keeps formula protection for text stored in a SQLite BLOB column (%j)",
	(value) => {
		expect(toCsv([{ name: "payload", kind: "binary" }], [[value]])).toBe(
			`payload\r\n'${value}\r\n`,
		);
	},
);

it("keeps a single NULL as a blank line and quotes an empty string", () => {
	expect(toCsv([{ name: "value", kind: "text" }], [[null], [""]])).toBe(
		'value\r\n\r\n""\r\n',
	);
});

it("exports just the header when the query returned no rows", () => {
	expect(toCsv([{ name: "id", kind: "number" }], [])).toBe("id\r\n");
});
