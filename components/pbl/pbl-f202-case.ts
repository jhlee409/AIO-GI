import type { PblCase } from './pbl-case';

export const strettaCase = {
    id: 'PBL_F2_02',
    title: '불응성 역류 증상의 검사와 치료',
    steps: [
        {
            type: 'introduction',
            title: '환자 파악',
            prompt: '47세 남성이 PPI 치료에도 호전되지 않는 흉골 뒤 작열감으로 왔습니다.',
            facts: [
                '13년 전 시작됐고, 5년 전부터는 잠을 자는 중에도 증상이 있었습니다. 상체를 높이거나 개비스콘을 복용하면 다소 호전됐습니다.',
                '최근 1년간 악화되고 쉰 목소리가 생겼습니다. 심장내과에서는 이상이 없다고 들었습니다.',
                '6개월 이상 PPI를 복용했으나 호전이 없었습니다. 항역류 내시경 치료를 원하며 수술은 원치 않습니다.',
            ],
            action: '검사 선택하기',
        },
        {
            type: 'question',
            title: '검사 선택',
            images: [{ id: 'menu', title: '전문기능검사 메뉴', tabLabel: '검사 메뉴', fileName: 'functional test menu.png' }],
            question: {
                kind: 'multiple',
                prompt: 'EGD 외에 어떤 검사를 추가하겠습니까? 검사 메뉴를 보고 해당하는 코드를 모두 고르세요.',
                choices: [
                    { id: 'GF0004', label: 'GF0004' },
                    { id: 'GF0006', label: 'GF0006' },
                    { id: 'GF0008', label: 'GF0008' },
                    { id: 'GF0009', label: 'GF0009' },
                ],
                correct: ['GF0008', 'GF0009'],
                hint: '산성 역류와 비산성 역류를 함께 확인하는 검사와, 하부식도괄약근의 위치 및 식도 운동을 평가하는 검사를 찾아보세요.',
                feedback: [
                    'GF0008은 식도내압검사, GF0009는 24시간 pH-임피던스 검사입니다.',
                    '이 증례에서는 식도내압검사로 운동 이상 여부와 하부식도괄약근 위치를 확인합니다. pH 센서는 괄약근 상연 5 cm 위에 위치시킵니다.',
                ],
            },
            action: '검사 결과 확인하기',
        },
        {
            type: 'question',
            title: '결과 해석',
            images: [
                { id: 'egd', title: '상부위장관 내시경', tabLabel: '내시경', fileName: 'EGD.png' },
                { id: 'manometry', title: '식도내압검사', tabLabel: '식도내압', fileName: 'Esophageal manometry.png' },
                { id: 'ph', title: '24시간 pH-임피던스 검사', tabLabel: 'pH·임피던스', fileName: '24hr pH monitoring result.png' },
            ],
            question: {
                kind: 'single',
                prompt: '세 검사 결과를 종합하면, 이 환자의 증상은 어느 범주에 가장 가깝습니까?',
                choices: [
                    { id: 'pathologic-acid', label: '병적 위산 역류가 있으며 산성 역류가 증상의 원인' },
                    { id: 'acid-sensitive', label: '병적 위산 역류는 없으나 산성 역류와 증상이 연관됨' },
                    { id: 'non-acid', label: '병적 위산 역류는 없으나 비산성 역류와 증상이 연관됨' },
                    { id: 'motility', label: '역류와 증상의 연관이 없으며 식도 운동성 질환이 있음' },
                    { id: 'functional', label: '역류와 증상의 연관이 없으며 식도 운동성 질환이 없음' },
                ],
                correct: ['non-acid'],
                hint: '산 노출 정도와 증상 연관성은 다른 지표입니다. 비산성 역류의 증상 연관성과 식도내압검사 결과도 함께 보세요.',
                feedback: ['이 증례의 해석은 병적 산 노출 없이 비산성 역류와 증상이 연관된 경우입니다.'],
            },
            action: '치료 판단하기',
        },
        {
            type: 'question',
            title: '치료 판단',
            question: {
                kind: 'single',
                prompt: '이 증례의 검사 결과를 근거로 당시 진료팀은 Stretta의 효과를 어떻게 판단했습니까?',
                choices: [
                    { id: 'expected', label: '효과를 기대할 수 있다고 판단했다' },
                    { id: 'not-expected', label: '효과를 기대하기 어렵다고 판단했다' },
                ],
                correct: ['expected'],
                hint: '위산 노출 정도만으로 판단하지 말고, 앞 단계에서 확인한 역류와 증상의 관계를 떠올려 보세요.',
                feedback: ['이 증례에서는 비산성 역류와 증상의 연관성을 근거로 효과를 기대했습니다. 이 판단은 당시 증례에서의 판단입니다.'],
            },
            action: '증례 정리 보기',
        },
        {
            type: 'summary',
            title: '증례 정리',
            summary: [
                '이 증례는 6개월 이상 PPI에 호전이 없는 heartburn으로 최근 증상이 악화되고, 항역류 내시경 치료를 원해서 본원을 방문한 환자로 검사에서 비산역류에 의한 증상으로 판정되어, stretta를 시행하면 효과를 기대할 수 있다고 판단한 증례입니다.',
                '핵심 포인트는 refractory GERD에서 항역류치료를 고려할 때, 효과를 예측하기 위해 시행해야 하는 검사와, 그 검사의 결과, 특히 25hr pH monitoring (impedence)의 결과를 해석하는 능력의 습듭입니다.',
                'stretta는 한 번 시행 비용이 약 390만원이고, 수술적 치료에 비해 장기적인 성적에 미치지는 못하는 것으로 여겨지나, 통상적인 약물치료에 비해 효과적이기 때문에, 수술적 치료의 대안으로는 적절한 치료법입니다.',
            ],
            action: '과제 확인하기',
        },
        {
            type: 'assignment',
            title: '과제',
            images: [{ id: 'assignment', title: '과제용 24시간 pH-임피던스 검사', tabLabel: '과제 자료', fileName: 'case.png' }],
            items: [
                'DeMeester score의 의미를 해석합니다.',
                'pH 검사와 임피던스 검사의 SAP·SI를 각각 해석합니다.',
                '검사 결과를 종합해 가장 적절한 증상 범주와 근거를 적습니다.',
            ],
            fileName: 'PBS_amc_F2_02_이름.docx',
            recipient: '담당 교수님',
        },
    ],
} as const satisfies PblCase;
