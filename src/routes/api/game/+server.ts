import { json } from '@sveltejs/kit';
import { access, app, pageData, readBody } from '$lib/server/app';
import { ROLES, UPGRADES } from '$lib/types';

export async function GET({ locals }) {
	return json(await pageData(locals));
}

const PERKS = ['coffee', 'pizza', 'praise', 'cat'] as const;

/** Дії поза брифом — GameAct з $lib/types. */
export async function POST({ request, locals }) {
	const b = await readBody(request);
	const bad = () => json({ error: 'Невідома дія.' }, { status: 400 });
	// Гру беремо лише для дії, яку впізнали: сміттєвий запит не має створювати нового гравця.
	const g = () => app(locals.pid);
	let r: { error?: string | null; note?: string } = {};
	switch (b.action) {
		case 'rest':
			r.error = g().rest();
			break;
		case 'reset':
			g().reset();
			break;
		case 'answer':
			r.error = g().answer(b.yes === true);
			break;
		case 'balance':
			if (!locals.owner) return json({ error: 'Баланс змінює лише власник.' }, { status: 403 });
			if (b.provider !== 'claude' && b.provider !== 'gemini') return bad();
			r.error = typeof b.usd === 'number' ? g().setBalance(b.provider, b.usd) : 'Невірна сума.';
			break;
		case 'perk': {
			const kind = PERKS.find((k) => k === b.kind);
			if (!kind) return bad();
			r = g().perk(kind, ROLES.find((x) => x === b.role));
			break;
		}
		case 'buy': {
			const item = UPGRADES.find((u) => u === b.item);
			if (!item) return json({ error: 'Такого не продають.' }, { status: 409 });
			r = g().buy(item);
			break;
		}
		case 'calm':
			if (typeof b.on !== 'boolean') return bad();
			g().setCalm(b.on);
			break;
		default:
			return bad();
	}
	if (r.error) return json({ error: r.error }, { status: 409 });
	return json({ game: g().view(), note: r.note, access: access(locals.pid, locals.owner) });
}
