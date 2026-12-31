export const TRAINING_RESET_LOCAL_ORIGIN = 'http://127.0.0.1:3192';
export const TRAINING_RESET_PRODUCTION_API_ORIGIN = 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app';
export function isTrainingCycleHelperHealth(value: unknown, appOrigin?: string): value is { destination: string; busy: boolean; archiveCsvVersion?:number;archiveJoiningVersion?:number } {
    if (!value || typeof value !== 'object') return false;
    const h = value as Record<string, unknown>;
    const local = typeof h.appOrigin === 'string' && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(h.appOrigin);
    return h.service === 'aio-gi-training-cycle' && h.version === 2 && h.backupProtocolVersion === 4 &&
        h.localSettingsVersion === 1 && typeof h.busy === 'boolean' &&
        typeof h.destination === 'string' && /^(?:[a-z]:[\\/].+|\\\\[^\\]+\\.+|\/[^/].+)/i.test(h.destination) &&
        (!appOrigin || h.appOrigin === appOrigin) &&
        (local ? h.apiOrigin === h.appOrigin : h.apiOrigin === TRAINING_RESET_PRODUCTION_API_ORIGIN);
}
