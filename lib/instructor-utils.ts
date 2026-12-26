/**
 * Instructor Utilities
 * 공통 메일 수신자 조회 로직
 * 기준: 해당 병원의 사용자 중 '메일수신여부' 필드가 'yes'인 사용자
 */
import type { QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { administratorRole, readAdministratorDirectory } from '@/lib/auth-server';
import { getRosterMailReceipt, getRosterEmail, ROSTER_MAIL_RECEIPT_FIELDS } from '@/lib/user-roster';

export interface InstructorInfo {
    email: string;
    name: string;
}

/**
 * 병원명으로 메일 수신 대상자 조회
 * '메일수신여부' 필드가 'yes'인 해당 병원 사용자만 반환
 * @param hospital 병원명
 * @returns 수신자 이메일과 이름 배열
 */
export async function findAllInstructorsByHospital(
    hospital: string, strict = false
): Promise<InstructorInfo[]> {
    const adminDb = getAdminDb();
    const recipients: InstructorInfo[] = [];
    const seenEmails = new Set<string>();
    
    try {
        console.log(`[findAllInstructorsByHospital] Searching for mail recipients (메일수신여부=yes) in hospital: ${hospital}`);
        
        // users 컬렉션에서 확인 ('병원'과 '병원명' 필드 모두 검색)
        const usersQueries = [
            adminDb.collection('users').where('병원', '==', hospital).get(),
            adminDb.collection('users').where('병원명', '==', hospital).get()
        ];
        
        const usersSnapshots = await Promise.all(usersQueries);
        const allDocs = new Map<string, QueryDocumentSnapshot>();
        
        for (const snapshot of usersSnapshots) {
            for (const doc of snapshot.docs) {
                if (!allDocs.has(doc.id)) {
                    allDocs.set(doc.id, doc);
                }
            }
        }

        // users 컬렉션이 비어 있으면 patients 컬렉션 폴백
        if (allDocs.size === 0) {
            const patientsQueries = [
                adminDb.collection('patients').where('병원', '==', hospital).get(),
                adminDb.collection('patients').where('병원명', '==', hospital).get()
            ];
            const patientsSnapshots = await Promise.all(patientsQueries);
            for (const snapshot of patientsSnapshots) {
                for (const doc of snapshot.docs) {
                    if (!allDocs.has(doc.id)) {
                        allDocs.set(doc.id, doc);
                    }
                }
            }
        }
        
        console.log(`[findAllInstructorsByHospital] Found ${allDocs.size} document(s) for hospital: ${hospital}`);

        for (const doc of allDocs.values()) {
            const userData = doc.data();
            const hasRosterMailField = ROSTER_MAIL_RECEIPT_FIELDS.some(field => Object.hasOwn(userData, field));
            const shouldReceiveMail = hasRosterMailField
                ? getRosterMailReceipt(userData) === 'yes'
                : String(userData['메일수신'] ?? '').trim().toLowerCase() === 'yes';
            
            if (shouldReceiveMail) {
                const email = getRosterEmail(userData).toLowerCase();
                const name = userData['이름'] || userData['성명'] || userData['name'] || '';
                
                if (email && !seenEmails.has(email)) {
                    seenEmails.add(email);
                    recipients.push({ email, name });
                    console.log(`[findAllInstructorsByHospital] Found mail recipient: ${email} (${name})`);
                }
            }
        }
        
        console.log(`[findAllInstructorsByHospital] Total found ${recipients.length} mail recipient(s) for hospital: ${hospital}`);
        console.log(`[findAllInstructorsByHospital] Recipient emails: ${recipients.map(r => r.email).join(', ')}`);
        return recipients;
    } catch (error) {
        console.error('Error finding mail recipients:', error);
        if (strict) throw error;
        return [];
    }
}

/** Resolve recipients from the authenticated submitter and the authoritative administrator directory.
 * A submission made by an administrator has exactly one recipient, the submitter.
 * A directory failure must never fall back to the institution's recipients. */
export async function findSimulatorResultRecipients(
    email: string,
    profile: { name?: string; hospital?: string } | null | undefined,
    submittedAsAdmin = false,
    strict = false,
): Promise<InstructorInfo[]> {
    const submitter = email.trim().toLowerCase();
    if (submittedAsAdmin || administratorRole(await readAdministratorDirectory(), submitter) === 'admin') {
        return [{ email: submitter, name: profile?.name || submitter }];
    }
    return profile?.hospital ? findAllInstructorsByHospital(profile.hospital, strict) : [];
}
