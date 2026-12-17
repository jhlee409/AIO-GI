/**
 * Error Handler Utilities
 * 공통 에러 처리 유틸리티
 */

/**
 * 에러 메시지 표시
 * @param message 에러 메시지
 * @param details 상세 정보 (선택)
 */
export function showError(message: string, details?: string): void {
    const fullMessage = details 
        ? `${message}\n\n상세 정보: ${details}` 
        : message;
    alert(fullMessage);
    console.error('[Error]', message, details);
}

/**
 * API 에러 처리
 * @param error 에러 객체
 * @param defaultMessage 기본 에러 메시지
 */
export function handleApiError(error: unknown, defaultMessage: string): void {
    const details = getErrorDetails(error);
    const message = details.message || details.error || defaultMessage;
    showError(message);
}

/** Read known fields from thrown errors, including Firebase and mail errors. */
export function getErrorDetails(error: unknown) {
    const fields = typeof error === 'object' && error !== null
        ? error as Record<string, unknown>
        : {};
    return {
        message: typeof fields.message === 'string' ? fields.message : undefined,
        error: typeof fields.error === 'string' ? fields.error : undefined,
        name: typeof fields.name === 'string' ? fields.name : undefined,
        stack: typeof fields.stack === 'string' ? fields.stack : undefined,
        code: typeof fields.code === 'string' || typeof fields.code === 'number' ? fields.code : undefined,
        status: typeof fields.status === 'number' ? fields.status : undefined,
        cause: fields.cause,
        responseCode: fields.responseCode,
        response: fields.response,
        command: fields.command,
    };
}

/**
 * 에러 메시지 추출
 * @param error 에러 객체
 * @param defaultMessage 기본 메시지
 * @returns 에러 메시지 문자열
 */
export function extractErrorMessage(error: unknown, defaultMessage: string): string {
    if (error instanceof Error) {
        return error.message;
    } else if (typeof error === 'string') {
        return error;
    }
    const details = getErrorDetails(error);
    if (details.message || details.error) return details.message || details.error || defaultMessage;
    if (typeof error === 'object') return JSON.stringify(error) ?? defaultMessage;
    return defaultMessage;
}

