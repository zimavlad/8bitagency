import { json } from '@sveltejs/kit';
import { app, peek, readBody } from '$lib/server/app';

const notesOf = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 5) : []);
/** Без picks — «беремо всі»; прислали щось криве — порожній вибір, і рушій сам скаже, чи так можна. */
const picksOf = (v: unknown) => (v === undefined ? undefined : Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)).slice(0, 7) : []);

/** Дії гравця у брифі — PlayerAct з $lib/types. */
export async function POST({ params, request, locals }) {
	const b = await readBody(request);
	// peek: чужий чи вигаданий id не має створювати гру; app — позначити, що гравець тут.
	const run = peek(locals.pid) && app(locals.pid).run(params.id);
	if (!run) return json({ error: 'Бриф не знайдено.' }, { status: 404 });
	let error: string | null = null;
	switch (b.action) {
		case 'pick':
			error = run.decide({ action: 'pick', index: typeof b.index === 'number' ? b.index : -1 });
			break;
		case 'retry':
			error = run.decide({ action: 'retry', picks: picksOf(b.picks) });
			break;
		case 'submit':
		case 'giveup':
		case 'continue':
		case 'more':
		case 'again':
			error = run.decide({ action: b.action });
			break;
		case 'edit':
		case 'feedback':
			error = run.decide({ action: b.action, notes: notesOf(b.notes) });
			break;
		case 'pause':
			run.setPaused(b.on === true);
			break;
		case 'drop':
			run.drop();
			break;
		default:
			return json({ error: 'Невідома дія.' }, { status: 400 });
	}
	if (error) return json({ error }, { status: 409 });
	// Даємо сценарію дійти до наступного кроку (клієнт заходить, команда сідає), щоб відповідь уже показувала зміну.
	await new Promise((r) => setTimeout(r, 30));
	return json({ state: run.state });
}
