import { peek } from '$lib/server/app';

/** Стільки вкладок на один бриф; відкрили ще — найстаріша закривається, щоб покинуті потоки не збирались без кінця. */
const MAX_STREAMS = 6;
const open = new Map<string, Set<() => void>>();

/** Живий стан брифу (SSE). Після перепідключення клієнт одразу отримує повний стан. */
export function GET({ params, request, locals }) {
	const g = peek(locals.pid);
	const run = g?.run(params.id);
	if (!g || !run) return new Response('not found', { status: 404 });
	const enc = new TextEncoder();
	const key = `${locals.pid}:${run.id}`;
	const mine = open.get(key) ?? new Set();
	open.set(key, mine);
	let stop = () => {};
	let flush = () => {};
	const stream = new ReadableStream({
		start(c) {
			let stale = false;
			let closed = false;
			// Читач не встигає — не складаємо стани в чергу: коли звільниться, отримає останній.
			const send = () => {
				if (closed) return;
				stale = (c.desiredSize ?? 0) <= 0;
				if (!stale) c.enqueue(enc.encode(`data: ${JSON.stringify({ state: run.state })}\n\n`));
			};
			flush = () => {
				if (stale) send();
			};
			const off = g.subscribe(run.id, send);
			const ping = setInterval(() => {
				if (!closed && (c.desiredSize ?? 0) > 0) c.enqueue(enc.encode(': ping\n\n'));
			}, 20000);
			stop = () => {
				if (closed) return;
				closed = true;
				off();
				clearInterval(ping);
				mine.delete(stop);
				if (!mine.size && open.get(key) === mine) open.delete(key);
				try {
					c.close();
				} catch {
					// уже закрито
				}
			};
			mine.add(stop);
			if (mine.size > MAX_STREAMS) [...mine][0]();
			send();
			if (request.signal.aborted) stop();
			else request.signal.addEventListener('abort', stop);
		},
		pull() {
			flush();
		},
		cancel() {
			stop();
		}
	});
	return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' } });
}
