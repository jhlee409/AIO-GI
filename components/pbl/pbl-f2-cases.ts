import caseData from '@/data/pbl/f2-cases.json';
import type { PblCase } from './pbl-case';
import { strettaCase } from './pbl-f202-case';

type F2Case = PblCase & {
    logTitle: string;
    sourceFolder: string;
};

const strettaFiles: Record<string, string> = {
    menu: '1. functional test menu image.png',
    egd: '2. EGD image.png',
    manometry: '3. Esophageal manometry image.png',
    ph: '4. 24hr pH monitoring result image.png',
    assignment: '5. case image.png',
};

const cases: Record<string, F2Case> = {
    ...(caseData as Record<string, F2Case>),
    '02': {
        ...strettaCase,
        logTitle: 'refractory GERD 환자의 검사와 치료',
        sourceFolder: 'PBL_amc_F2_02_Stretta',
        steps: (strettaCase.steps as PblCase['steps']).map(step => ({
            ...step,
            images: step.images?.map(image => ({ ...image, localFile: strettaFiles[image.id] })),
        })),
    },
};

export function getPblF2Case(caseNumber: string) {
    return /^(?:0[1-9]|1[0-4])$/.test(caseNumber) ? cases[caseNumber] : undefined;
}

export const pblF2Cases = Object.entries(cases).sort(([left], [right]) => left.localeCompare(right));
