import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isAdmin, ownsRun } from '$lib/server/app';

/** Картинки брифу з тому /data — лише їхньому гравцеві. Імена перевіряємо, щоб не вийти за межі теки. */
export async function GET({ params, request, locals }) {
	const no = () => new Response('not found', { status: 404 });
	if (!/^r[a-z0-9]+$/.test(params.run) || !/^[a-z]+-[a-z0-9]+\.(png|jpg)$/.test(params.file)) return no();
	if (!ownsRun(locals.pid, params.run) && !locals.owner && !isAdmin(request)) return no();
	try {
		const data = await readFile(join(process.env.DATA_DIR ?? './data', 'images', params.run, params.file));
		return new Response(data, { headers: { 'content-type': params.file.endsWith('png') ? 'image/png' : 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' } });
	} catch {
		return no();
	}
}
