export const EGD_VARIATION_ITEMS = [
    { description: '가장 먼저 보세요. 전체 과정 해설 동영상입니다', codes: ['A1'] },
    { description: '정상 위에서 Expert의 검사 전과정 B', codes: ['B1', 'B2'] },
    { description: 'STG with Bilroth II reconstruction state에서 검사 전과정 C', codes: ['C1', 'C2'] },
    { description: 'STG with Bilroth I reconstruction state에서 검사 전과정 D', codes: ['D1', 'D2'] },
    { description: '후두부 접근 시 구역이 심해 후두를 관찰할 수 없다 E', codes: ['E1', 'E2', 'E3', 'E4'] },
    { description: 'epiglotis가 닫혀서 후부두 전체가 보이는 사진을 찍을 수가 없다 F', codes: ['F1', 'F2', 'F3'] },
    { description: '식도가 너무 tortuous 해서 화면 중앙에 놓고 전진하기 힘든다 G', codes: ['G1'] },
    { description: 'z line이 stomach 쪽으로 내려가 있어 z line이 보이지 않는다 H', codes: ['H1', 'H2'] },
    { description: 'fundus, HB 경계부위가 심하게 꺽어져 있어, antrum 쪽으로 진입이 안된다 I', codes: ['I1', 'I2'] },
    { description: 'pyloric ring이 계속 닫혀있고 움직여서 scope의 통과가 어렵다 J', codes: ['J1', 'J2', 'J3', 'J4', 'J5'] },
    { description: '십이지장 벽에 닿기만 하고, SDA의 위치를 찾지 못하겠다 K', codes: ['K1'] },
    { description: 'bulb에 들어가 보니, SDA가 사진 상 우측이 아니라 좌측에 있다 L', codes: ['L1'] },
    { description: '제2부에서 scope를 당기면 전진해야 하는데, 전진하지 않고 그냥 빠진다 M', codes: ['M1'] },
    { description: '십이지장 2nd portion인데, ampulla가 안보이는데 prox 쪽에 있는 것 같다 N', codes: ['N1', 'N2', 'N3'] },
    { description: 'minor papilla를 AOP로 착각하지 않으려면 O', codes: ['O1', 'O2', 'O3'] },
    { description: 'antrum GC에 transverse fold가 있어 그 distal part 부분이 가려져 있다 P', codes: ['P1', 'P2'] },
    { description: '전정부에서 노브를 up을 했는데도, antrum에 붙어서, angle을 관찰할 수 없다 Q', codes: ['Q1', 'Q2', 'Q3'] },
    { description: '환자의 belcing이 너무 심해 공기가 빠져 fold가 펴지지 않는다 R', codes: ['R1', 'R2', 'R3'] },
    { description: 'proximal gastrectomy with double tract reconstruction에서 검사 전과정 S', codes: ['S1'] },
    { description: 'McKeown/Ivor_Lewis op 받은 환자에서 EGD 검사 T', codes: ['T1', 'T2'] },
];

export const EGD_VARIATION_REQUIRED_CODES = EGD_VARIATION_ITEMS.flatMap(item =>
    item.codes.filter(code => /^[A-Z]1$/.test(code))
);

/** Keep all variation rows together, with required and optional codes independently ascending. */
export function orderEgdVariationReportRows<T extends { category: string; title: string }>(rows: T[]): T[] {
    const isVariation = (row: T) => row.category.trim().toLowerCase().replace(/\s+/g, ' ') === 'egd variation';
    const firstIndex = rows.findIndex(isVariation);
    if (firstIndex < 0) return rows;

    const requiredCodes = new Set(EGD_VARIATION_REQUIRED_CODES);
    const ordered = rows.filter(isVariation).sort((left, right) => {
        const a = left.title.trim().toUpperCase();
        const b = right.title.trim().toUpperCase();
        return Number(requiredCodes.has(b)) - Number(requiredCodes.has(a))
            || a.localeCompare(b, 'en', { numeric: true });
    });

    return [...rows.slice(0, firstIndex), ...ordered, ...rows.slice(firstIndex).filter(row => !isVariation(row))];
}
