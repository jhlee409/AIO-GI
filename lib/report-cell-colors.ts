export const REPORT_CELL_COLORS = {
    completed: '#bbf7d0',
    recent: '#fef08a',
    inactive: '#e5e7eb',
} as const;

export type ReportCellColor = typeof REPORT_CELL_COLORS[keyof typeof REPORT_CELL_COLORS];

/** Only completed yes and positive EGD completion counts receive a completion fill. */
export function reportCellBackground(value: unknown, recent: boolean, inactive: boolean): ReportCellColor | undefined {
    if (inactive) return REPORT_CELL_COLORS.inactive;
    const text = String(value ?? '').trim().toLowerCase();
    const completed = text === 'yes' || (/^\d+$/.test(text) && Number(text) > 0);
    return completed ? (recent ? REPORT_CELL_COLORS.recent : REPORT_CELL_COLORS.completed) : undefined;
}
