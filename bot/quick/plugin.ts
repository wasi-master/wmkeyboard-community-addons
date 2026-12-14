/**
 * Draws a plugin's panel: `wmpy preview` runs the plugin in wm-python's
 * sandbox and serves its panel, and a headless browser photographs it, light
 * (<id>.png) and dark (<id>-dark.png).
 *
 * Runs after cli/wmpy.ts in the same tokenless job. A panel that does not
 * draw never fails the submission: it may need a server, a setting or a
 * permission a fresh copy lacks. It leaves a note in report.json instead.
 *
 * Env: OUT_DIR, WMPY (the binary; `wmpy` on PATH when unset), and either
 *   RENDER_DIR  request.json + plugin.wmplugin, for one submission
 *   PLUGIN_IDS  published ids separated by spaces, or `missing` for every
 *               published plugin without a preview (plugin-previews.yml)
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { chromium, type Browser } from 'playwright';
import { checkedId, checkedType, env, main, REPO_ROOT } from '../src/cli/io.ts';
import { TYPES } from '../src/constants.ts';
import { readPluginArchive } from '../src/plugin.ts';
import { addPanelPictures, panelProblem, type PanelState } from '../src/panel.ts';
import { readPublished } from '../src/repo.ts';
import { unpackPlugin } from '../src/wmpy.ts';

const START_MS = 30_000;
/** How long a panel may take to settle: one that loads something redraws after its first frame. */
const SETTLE_MS = 15_000;
const QUIET_MS = 1_500;
/** A phone's width, and the most of a long panel worth showing. */
const WIDTH = 412;
const MAX_HEIGHT = 900;

/** The panel as a plain rectangle, whole instead of scrolled, without the page's console strip. */
const CSS = `
	html, body, #app, .wp-app { height: auto !important; }
	.wp-strip { display: none !important; }
	.wp-panel { width: ${WIDTH}px; max-height: ${MAX_HEIGHT}px !important; overflow: hidden !important; border: 0 !important; border-radius: 0 !important; padding: 16px !important; }
	*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function timeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: NodeJS.Timeout;
	return Promise.race([work, new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error(what)), ms)))]).finally(() => clearTimeout(timer));
}

/** Starts `wmpy preview` on [dir] and waits for the one line that says where it listens. */
async function serve(binary: string, dir: string, theme: string): Promise<{ child: ChildProcess; url: URL }> {
	const child = spawn(binary, ['preview', dir, '--print-url', '--no-watch', '--theme', theme], {
		stdio: ['ignore', 'pipe', 'pipe'],
		env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', NO_COLOR: '1' },
	});
	let stderr = '';
	child.stderr!.on('data', (b: Buffer) => (stderr = (stderr + b.toString('utf8')).slice(-2000)));
	const line = new Promise<string>((ok, fail) => {
		createInterface({ input: child.stdout! }).once('line', ok);
		child.once('error', fail);
		child.once('exit', (code) => fail(new Error(`wmpy preview stopped (exit ${code}): ${stderr.trim().split('\n')[0] ?? ''}`)));
	});
	// Handled here too, so a late exit after the race is settled is not an unhandled rejection.
	line.catch(() => {});
	try {
		const url = new URL((JSON.parse(await timeout(line, START_MS, 'wmpy preview did not start')) as { url: string }).url);
		if (url.hostname !== '127.0.0.1') throw new Error('wmpy preview is not on loopback');
		return { child, url };
	} catch (e) {
		child.kill('SIGKILL');
		throw e;
	}
}

/** The panel's state once it stopped changing, or as it is when time is up (a clock never stops). */
async function settled(url: URL): Promise<PanelState> {
	const api = new URL('/api/state', url);
	api.search = url.search;
	const until = Date.now() + SETTLE_MS;
	let last: PanelState | null = null;
	let since = Date.now();
	for (;;) {
		const r = await fetch(api, { signal: AbortSignal.timeout(START_MS) });
		if (!r.ok) throw new Error(`wmpy preview answered ${r.status}`);
		const now = (await r.json()) as PanelState;
		if (now.version !== last?.version) since = Date.now();
		last = now;
		if (Date.now() - since >= QUIET_MS || Date.now() >= until) return now;
		await sleep(200);
	}
}

/** Draws [id]'s panel from [payload] into [out]. Returns the files written, and why there are none. */
async function draw(browser: Browser, binary: string, id: string, payload: Uint8Array, out: string): Promise<{ images: string[]; note: string | null }> {
	const dir = mkdtempSync(join(tmpdir(), 'panel-'));
	const images: string[] = [];
	try {
		unpackPlugin(readPluginArchive(payload), dir);
		for (const theme of ['light', 'dark'] as const) {
			const { child, url } = await serve(binary, dir, theme);
			try {
				const problem = panelProblem(await settled(url));
				if (problem) return { images, note: problem };
				url.searchParams.set('embed', '1');
				url.searchParams.set('theme', theme);
				const page = await browser.newPage({ viewport: { width: WIDTH, height: MAX_HEIGHT }, deviceScaleFactor: 2 });
				try {
					// The panel may name pictures on the internet; only wmpy's own page is loaded.
					await page.route('**/*', (route) => (new URL(route.request().url()).origin === url.origin || route.request().url().startsWith('data:') ? route.continue() : route.abort()));
					await page.goto(url.href, { waitUntil: 'load', timeout: START_MS });
					const panel = page.locator('.wp-panel').first();
					await panel.waitFor({ timeout: START_MS });
					await page.addStyleTag({ content: CSS });
					await page.waitForTimeout(500);
					const name = theme === 'light' ? `${id}.png` : `${id}-dark.png`;
					await panel.screenshot({ path: join(out, name) });
					images.push(name);
				} finally {
					await page.close();
				}
			} finally {
				child.kill('SIGKILL');
			}
		}
		return { images, note: null };
	} catch (e) {
		return { images, note: `Its panel could not be drawn: ${(e as Error).message.split('\n')[0]!.slice(0, 300)}` };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

main(async () => {
	const out = resolve(env('OUT_DIR'));
	mkdirSync(out, { recursive: true });
	const binary = process.env.WMPY || 'wmpy';
	const ids = process.env.PLUGIN_IDS?.trim();
	const browser = await chromium.launch();
	try {
		if (ids) {
			const plugins = readPublished(REPO_ROOT).filter((p) => p.meta.type === 'plugin');
			const wanted = ids === 'missing' ? plugins.filter((p) => !p.meta.previews.length).map((p) => p.meta.id) : ids.split(/\s+/).map(checkedId);
			for (const id of wanted) {
				const p = plugins.find((x) => x.meta.id === id);
				if (!p) throw new Error(`${id} is not a published plugin`);
				const { images, note } = await draw(browser, binary, id, readFileSync(join(REPO_ROOT, p.dir, TYPES.plugin.file)), out);
				console.log(`${id}: ${note ?? images.join(', ')}`);
			}
			return;
		}
		const input = resolve(env('RENDER_DIR'));
		const request = JSON.parse(readFileSync(join(input, 'request.json'), 'utf8')) as { type: unknown; id: unknown; file: unknown };
		if (checkedType(request.type) !== 'plugin' || request.file !== TYPES.plugin.file) throw new Error('request.json is not for a plugin');
		const { images, note } = await draw(browser, binary, checkedId(request.id), readFileSync(join(input, TYPES.plugin.file)), out);
		console.log(note ?? images.join(', '));
		const report = join(out, 'report.json');
		if (existsSync(report)) writeFileSync(report, JSON.stringify(addPanelPictures(JSON.parse(readFileSync(report, 'utf8')), images, note), null, 2) + '\n');
	} finally {
		await browser.close();
	}
});
