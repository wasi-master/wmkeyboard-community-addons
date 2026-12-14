/** What quick/plugin.ts makes of `wmpy preview`'s state, apart from the browser so it can be tested without one. */
import type { QuickReport } from './comment.ts';

/** The part of `GET /api/state` that says whether there is a panel to photograph. */
export interface PanelState {
	version: number;
	status: 'ready' | 'failed' | 'no_panel';
	ui: { root: unknown[] };
	error: { message: string; file?: string | null; line?: number | null } | null;
}

/** Why [state] is not worth a picture, or null when it is. */
export function panelProblem(state: PanelState): string | null {
	if (state.status === 'no_panel') return 'It has no panel, so there is no preview to draw.';
	if (state.error || state.status === 'failed') {
		const e = state.error;
		const place = e?.file ? ` (${e.file}${e.line ? `:${e.line}` : ''})` : '';
		return `Its panel failed when it was opened for the preview: ${(e?.message ?? 'no reason given').slice(0, 300)}${place}`;
	}
	if (!state.ui.root.length) return 'Its panel was empty when it was opened for the preview.';
	return null;
}

/** The wmpy report with the panel's pictures, or the note on why there are none. Never changes the verdict. */
export function addPanelPictures(report: QuickReport, images: string[], note: string | null): QuickReport {
	return { ...report, images, notes: [...(report.notes ?? []), ...(note ? [note] : [])] };
}
