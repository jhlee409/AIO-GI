import { NextRequest } from 'next/server';
import { getAdminAuth } from '@/lib/firebase-admin';
import { isAdminEmail } from '@/lib/auth-server';
import { patientVaultKey } from '@/lib/egd-patient-vault-key';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function POST(request: NextRequest) {
    return patientVaultKey(request, {
        verifyToken: token => getAdminAuth().verifyIdToken(token, true),
        isAdministrator: isAdminEmail,
        readSecret: () => process.env.EGD_PATIENT_VAULT_MASTER_KEY,
    });
}
