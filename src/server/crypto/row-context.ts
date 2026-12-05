export function rowAssociatedData(
	table: string,
	column: string,
	id: string,
): Buffer {
	return Buffer.from(JSON.stringify([`${table}.${column}`, id]));
}
