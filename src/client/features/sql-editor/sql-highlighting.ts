import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";

// Each token class gets its own hue from the design tokens, so the colours
// follow the theme and keep 4.5:1 on the editor surface in both of them.
export const sqlHighlightColors = {
	keyword: "link",
	string: "success",
	number: "primary",
	comment: "muted-foreground",
} as const;

const color = (token: keyof typeof sqlHighlightColors) =>
	`var(--${sqlHighlightColors[token]})`;

export const sqlHighlighting = syntaxHighlighting(
	HighlightStyle.define([
		{ tag: [tags.keyword, tags.typeName], color: color("keyword") },
		{
			tag: [tags.string, tags.special(tags.string)],
			color: color("string"),
		},
		{ tag: [tags.number, tags.bool, tags.null], color: color("number") },
		{ tag: tags.comment, color: color("comment"), fontStyle: "italic" },
	]),
);
