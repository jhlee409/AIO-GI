export const ROSTER_EMAIL_FIELDS = ['이메일', 'email', 'Email', 'EMAIL'] as const;

export const ROSTER_MAIL_RECEIPT_FIELD = '메일수신여부';
export const ROSTER_MAIL_RECEIPT_FIELDS = [ROSTER_MAIL_RECEIPT_FIELD, '메일 수신 여부', '대표여부', '대표 여부'] as const;
export const ROSTER_FIELD_DESCRIPTIONS: Readonly<Partial<Record<string, string>>> = {
    합류일: '실제 교육 합류일(YYYY-MM-DD). 비워 두면 명단 최초 등록일을 사용하며 합류 전에 마감된 리포트 셀을 회색으로 표시합니다.',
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

/** Optional roster date; normalize Excel serials and calendar dates without host timezone drift. */
export function normalizeRosterJoinDate(value:unknown):string|null {
    if(value===undefined||value===null||typeof value==='string'&&!value.trim())return '';
    if(typeof value==='number'&&Number.isFinite(value)&&value>=36526&&value<109575)
        value=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000).toISOString().slice(0,10);
    if(typeof value!=='string')return null;
    const match=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value.trim());
    if(!match)return null;
    const y=Number(match[1]),m=Number(match[2]),d=Number(match[3]),date=new Date(Date.UTC(y,m-1,d));
    if(y<2000||y>2199||date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)return null;
    return String(y)+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
}
export function rosterJoinedAt(row:Record<string,unknown>):number|undefined {
    if(String(row['합류일']??'').trim()) {
        const day=normalizeRosterJoinDate(row['합류일']);return day?Date.parse(day+'T00:00:00+09:00'):undefined;
    }
    const value=row._rosterAddedAt??row.createdAt;
    if(value&&typeof value==='object') {
        if('toDate' in value&&typeof value.toDate==='function'){const time=value.toDate().getTime();return Number.isFinite(time)?time:undefined;}
        const stamp=value as {seconds?:number;_seconds?:number};
        if(Number.isFinite(stamp.seconds??stamp._seconds))return Number(stamp.seconds??stamp._seconds)*1000;
        if(value instanceof Date)return Number.isFinite(value.getTime())?value.getTime():undefined;
    }
    if(typeof value==='string') {
        const day=normalizeRosterJoinDate(value),parsed=Date.parse(day?day+'T00:00:00+09:00':value);
        return Number.isFinite(parsed)?parsed:undefined;
    }
    return undefined;
}
