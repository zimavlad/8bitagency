/**
 * Відкриті вікна, нижнє перше. Escape закриває верхнє, а не те, про яке випадково знає сторінка:
 * вікна живуть у різних компонентах (вхідні, робота, портфоліо, рішення).
 */
const open: { close?: () => void }[] = [];

/** Вікно відкрилось; повертає, що викликати, коли його не стане. */
export function opened(w: { close?: () => void }): () => void {
	open.push(w);
	return () => void open.splice(open.indexOf(w), 1);
}

/** Закрити верхнє вікно. false — вікон нема; те, що чекає рішення й не закривається, просто лишається. */
export function closeTop(): boolean {
	const w = open.at(-1);
	w?.close?.();
	return !!w;
}
