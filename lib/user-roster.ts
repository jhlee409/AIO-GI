export const ROSTER_EMAIL_FIELDS = ['이메일', 'email', 'Email', 'EMAIL'] as const;

export const ROSTER_MAIL_RECEIPT_FIELD = '메일수신여부';
export const ROSTER_MAIL_RECEIPT_FIELDS = [ROSTER_MAIL_RECEIPT_FIELD, '메일 수신 여부', '대표여부', '대표 여부'] as const;
export const ROSTER_FIELD_DESCRIPTIONS: Readonly<Partial<Record<string, string>>> = {
    활성상태: '현재 프로그램에 참가한 사용자',
    교육자: '실제 교육을 담당하는 교육자',
    [ROSTER_MAIL_RECEIPT_FIELD]: '해당 교육기관에서 각 피교육자의 교육 진도 및 각종 진행 상황을 메일로 전달받게 되는 교육자',
};

/** Existing representative columns remain readable, with the new field taking priority. */
export function getRosterMailReceipt(row: Record<string, unknown>): 'yes' | 'no' {
    const field = ROSTER_MAIL_RECEIPT_FIELDS.find(key => Object.hasOwn(row, key));
    return field && String(row[field] ?? '').trim().toLowerCase() === 'yes' ? 'yes' : 'no';
}

/** Return a single display/storage field without modifying the supplied record. */
export function normalizeRosterMailReceipt(row: Record<string, unknown>): Record<string, unknown> {
    const normalized = { ...row };
    for (const alias of ROSTER_MAIL_RECEIPT_FIELDS.slice(1)) delete normalized[alias];
    normalized[ROSTER_MAIL_RECEIPT_FIELD] = getRosterMailReceipt(row);
    return normalized;
}

export type RosterCollection = 'users' | 'patients';

export function isRosterCollection(value: unknown): value is RosterCollection {
    return value === 'users' || value === 'patients';
}

export function isRosterDocumentId(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0 &&
        !value.includes('/') && value !== '.' && value !== '..';
}

export function isRosterPasswordField(field: string): boolean {
    const normalized = field.replace(/\s/g, '').toLowerCase().replace(/_\d+$/, '');
    return normalized === 'password' || normalized === '비밀번호' || normalized === '비번';
}

export function omitRosterPasswords(row: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(row).filter(([field]) => !isRosterPasswordField(field)));
}

export function getRosterEmail(row: Record<string, unknown>): string {
    for (const field of ROSTER_EMAIL_FIELDS) {
        const email = String(row[field] ?? '').trim();
        if (email) return email;
    }
    return '';
}

export function hasRosterEmailMatching(row: Record<string, unknown>, matches: (email: string) => boolean): boolean {
    return ROSTER_EMAIL_FIELDS.some(field => matches(String(row[field] ?? '').trim()));
}

export function getRosterPassword(row: Record<string, unknown>): string {
    for (const field of ['비밀번호', 'password', 'Password', 'PASSWORD']) {
        const password = String(row[field] ?? '').trim();
        if (password) return password;
    }
    return '';
}

export type IndexedRosterUser = Record<string, unknown> & { _id: string };

function rosterTimestamp(value: unknown): number {
    if (typeof value === 'string') return Date.parse(value) || 0;
    const timestamp = value as { seconds?: number; _seconds?: number; nanoseconds?: number; _nanoseconds?: number } | null;
    return Number(timestamp?.seconds ?? timestamp?._seconds ?? 0) * 1000 +
        Number(timestamp?.nanoseconds ?? timestamp?._nanoseconds ?? 0) / 1e6;
}

export function getRosterDuplicateGroups(users: IndexedRosterUser[]) {
    const groups = new Map<string, IndexedRosterUser[]>();
    for (const user of users) {
        const email = getRosterEmail(user).toLowerCase();
        const name = String(user['이름'] || user['성명'] || user.name || '').trim();
        const hospital = String(user['병원'] || user['병원명'] || user.hospital || '').trim();
        const year = String(user['년도'] ?? user['연도'] ?? user.year ?? '').trim();
        const position = String(user['직위'] || user['직책'] || user.position || '').trim();
        if (!isRosterDocumentId(user._id) || !name || !email) continue;
        const key = JSON.stringify([email, name, hospital, year, position]);
        const group = groups.get(key) ?? [];
        group.push(user);
        groups.set(key, group);
    }

    return [...groups.values()].filter(group => group.length > 1).map(group => {
        group.sort((a, b) => rosterTimestamp(b.createdAt) - rosterTimestamp(a.createdAt) || a._id.localeCompare(b._id));
        const [keep, ...remove] = group;
        return { keep, remove };
    });
}

export function isValidRosterEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isRosterInactive(row: Record<string, unknown>): boolean {
    const status = row['활성상태'] ?? row.active ?? row.Active ?? row.ACTIVE;
    return ['no', 'inactive', 'false', '0', '비활성', '아니오'].includes(String(status ?? '').trim().toLowerCase());
}
