import { expect, it } from 'vitest';
import { closeTop, opened } from './windows';

it('Escape закриває верхнє вікно, а не нижнє; порядок закриття довільний', () => {
	const log: string[] = [];
	expect(closeTop()).toBe(false);
	const a = opened({ close: () => log.push('a') });
	const b = opened({ close: () => log.push('b') });
	expect(closeTop()).toBe(true);
	b();
	closeTop();
	expect(log).toEqual(['b', 'a']);
	const c = opened({});
	a();
	expect(closeTop()).toBe(true);
	expect(log).toEqual(['b', 'a']);
	c();
	expect(closeTop()).toBe(false);
});
