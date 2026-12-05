export const CPX_DYSPHAGIA_CASE = 'cpx_01';
export const CPX_DYSPHAGIA_STT_MODEL = 'gpt-transcribe';
export const CPX_DYSPHAGIA_TTS_MODEL = 'gpt-realtime-2.1-mini';

export function isCpxDysphagiaPilot(caseId: unknown): boolean {
    return caseId === CPX_DYSPHAGIA_CASE;
}

