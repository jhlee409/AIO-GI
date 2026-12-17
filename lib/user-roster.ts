export const ROSTER_EMAIL_FIELDS = ['이메일', 'email', 'Email', 'EMAIL'] as const;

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
