import { json } from '@sveltejs/kit';
import { app, readBody } from '$lib/server/app';

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Старт брифу: {briefId} з вхідних або {custom: {business, goals, wishes, competitors, usp}}. */
export async function POST({ request, locals }) {
	const body = await readBody(request);
	const c = body.custom && typeof body.custom === 'object' ? (body.custom as Record<string, unknown>) : null;
	const custom = c ? { business: text(c.business), goals: text(c.goals), wishes: text(c.wishes), competitors: text(c.competitors), usp: text(c.usp) } : undefined;
	const { run, error, code } = app(locals.pid).start({ briefId: text(body.briefId), custom }, { owner: locals.owner });
	if (code) return json({ error, code }, { status: 429 });
	if (error || !run) return json({ error }, { status: 409 });
	return json({ id: run.id, state: run.state });
}
