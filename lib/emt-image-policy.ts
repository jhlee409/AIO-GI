export const EMT_IMAGE_POLICY_ID = 'emt-fixed-info-and-unique-view-v1';
export const EMT_IMAGE_RULE_MESSAGE = '이미지 업로드 규칙 위반';
export const EMT_IMAGE_RULE_CODE = 'EMT_IMAGE_RULE_VIOLATION';
export const EMT_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const EMT_IMAGE_BATCH_BYTES = 5 * 1024 * 1024;
export const EMT_IMAGE_BATCH_COUNT = 4;
export const EMT_IMAGE_MAX_PIXELS = 8 * 1024 * 1024;

export class EmtImageRuleViolation extends Error {
    readonly code = EMT_IMAGE_RULE_CODE;
    constructor() { super(EMT_IMAGE_RULE_MESSAGE); this.name = 'EmtImageRuleViolation'; }
}

export function isEmtImageRuleViolation(error: unknown): boolean {
    return !!error && typeof error === 'object' && 'code' in error && error.code === EMT_IMAGE_RULE_CODE;
}

export interface EmtImageValidationSummary {
    policyId: string;
    count: number;
    sessionId: string;
    checkedAt: number;
    digest: string;
}
