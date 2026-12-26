/**
 * API Route: Restore Deleted Users to Firebase Authentication
 * Restores users from Realtime Database deletion records
 * CRITICAL: Only accessible from server-side
 */
import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { administratorRole, readAdministratorDirectory } from '@/lib/auth-server';
import { withRosterSyncLease } from '@/lib/roster-auth-sync';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminAuth, getAdminRealtimeDb, getAdminDb } from '@/lib/firebase-admin';
import { getErrorDetails } from '@/lib/error-handler';

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const adminAuth = getAdminAuth();
        const realtimeDb = getAdminRealtimeDb();
        const body = await request.json();
        const { recordKey } = body;

        if (typeof recordKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(recordKey)) {
            return NextResponse.json(
                { error: 'Valid record key is required' },
                { status: 400 }
            );
        }

        const adminDb = getAdminDb();
        return await withRosterSyncLease(adminDb, async () => {
            const admins = await readAdministratorDirectory(adminDb);
            // Get deletion record from Realtime Database
            const recordRef = realtimeDb.ref(`auth_deletions/${recordKey}`);
            const snapshot = await recordRef.once('value');
            const record = snapshot.val();

            if (!record) {
                return NextResponse.json(
                    { error: 'Deletion record not found' },
                    { status: 404 }
                );
            }

            const results = {
                restored: 0,
                failed: 0,
                errors: [] as string[],
            };

            // Restore users
            if (record.deletedUsers && Array.isArray(record.deletedUsers)) {
                for (const userData of record.deletedUsers) {
                    try {
                        if (administratorRole(admins, userData.email)) continue;
                        // Check if user already exists
                        try {
                            await adminAuth.getUserByEmail(userData.email);
                            // User already exists, skip
                            continue;
                        } catch (error) {
                            // User doesn't exist, create it
                            if (getErrorDetails(error).code === 'auth/user-not-found') {
                                // Try to get password from users collection (fallback to patients for backward compatibility)
                                let password: string | undefined;
                                try {
                                    let usersSnapshot = await adminDb.collection('users')
                                        .where('이메일', '==', userData.email)
                                        .limit(1)
                                        .get();

                                    if (usersSnapshot.empty) {
                                        // Try alternative email field names in users collection
                                        usersSnapshot = await adminDb.collection('users')
                                            .where('email', '==', userData.email)
                                            .limit(1)
                                            .get();
                                    }

                                    if (usersSnapshot.empty) {
                                        // Fallback to patients collection
                                        usersSnapshot = await adminDb.collection('patients')
                                            .where('이메일', '==', userData.email)
                                            .limit(1)
                                            .get();

                                        if (usersSnapshot.empty) {
                                            usersSnapshot = await adminDb.collection('patients')
                                                .where('email', '==', userData.email)
                                                .limit(1)
                                                .get();
                                        }
                                    }

                                    if (!usersSnapshot.empty) {
                                        const userDataFromDb = usersSnapshot.docs[0].data();
                                        password = userDataFromDb['비밀번호'] || userDataFromDb['password'] || userDataFromDb['Password'] || userDataFromDb['PASSWORD'];
                                    }
                                } catch (dbError) {
                                    console.warn(`Could not fetch password for ${userData.email}:`, dbError);
                                }

                                // If no password found, generate a cryptographically strong temporary password
                                if (!password) {
                                    password = `Temp-${randomBytes(18).toString('base64url')}!`;
                                }

                                // Create user with email and password
                                await adminAuth.createUser({
                                    email: userData.email,
                                    displayName: userData.displayName,
                                    password: password,
                                    emailVerified: false,
                                });
                                results.restored++;
                            } else {
                                throw error;
                            }
                        }
                    } catch (err) {
                        console.error(`Failed to restore user ${userData.email}:`, err);
                        results.failed++;
                        results.errors.push(String(userData.email) + ': 계정 복원을 완료하지 못했습니다.');
                    }
                }
            }

            // Mark record as restored
            await recordRef.update({
                restored: true,
                restoredAt: new Date().toISOString(),
                restoredCount: results.restored,
            });

            return NextResponse.json({
                success: true,
                results: {
                    restored: results.restored,
                    failed: results.failed,
                    errors: results.errors.slice(0, 10),
                },
            });
        });
    } catch (error) {
        console.error('Error in auth restore route:', error);
        return NextResponse.json(
            { error: 'Failed to restore users from Firebase Authentication' },
            { status: 500 }
        );
    }
}

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const realtimeDb = getAdminRealtimeDb();
        const recordsRef = realtimeDb.ref('auth_deletions');
        const snapshot = await recordsRef.orderByChild('timestamp').limitToLast(50).once('value');
        const records = snapshot.val();

        const recordsList = records ? Object.keys(records).map(key => ({
            key,
            ...records[key],
        })).reverse() : [];

        return NextResponse.json({
            success: true,
            records: recordsList,
        });
    } catch (error) {
        console.error('Error fetching deletion records:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to fetch deletion records' },
            { status: 500 }
        );
    }
}

