const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

const hospitalAliases = [
    ['amc', '서울아산병원', '아산병원', 'asan medical center'],
    ['세브란스', '세브란스병원', '신촌세브란스', '신촌세브란스병원', '연세대학교 세브란스병원', 'severance'],
    ['한림대성심', '한림대평촌성심', '한림대성심병원', '한림대학교성심병원', '한림대학교 성심병원', '한림성심', '한림성심병원'],
];

export function isInstitutionHospital(institution: string, hospital: string) {
    const a = normalized(institution), b = normalized(hospital);
    return a === b || hospitalAliases.some(aliases => aliases.includes(a) && aliases.includes(b));
}
