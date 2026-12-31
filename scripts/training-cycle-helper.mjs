import { getAuth } from 'firebase-admin/auth';
import path from 'node:path';
import { assertNode } from './toolchain.mjs';
import { readBackupSettings } from './workstation-settings.mjs';
import { fileURLToPath } from 'node:url';
import env from '@next/env';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { createTrainingCycleHelper } from '../lib/training-cycle-helper.ts';
import { readVerifiedCycleSnapshot } from '../lib/training-cycle-backup.ts';
import { verifyArchivedReport } from './restore-training-cycle-backup.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let appOrigin = 'https://amcgi-bulletin.web.app';
let apiOrigin = process.env.TRAINING_CYCLE_API_ORIGIN || undefined;
for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (!value) throw new Error('Only --app-origin ORIGIN and --api-origin ORIGIN are supported');
    if (flag === '--app-origin') appOrigin = value;
    else if (flag === '--api-origin') apiOrigin = value;
    else throw new Error('Only --app-origin ORIGIN and --api-origin ORIGIN are supported');
}
assertNode();
env.loadEnvConfig(root);
if (!apiOrigin && process.env.TRAINING_CYCLE_API_ORIGIN) {
    apiOrigin = process.env.TRAINING_CYCLE_API_ORIGIN;
}
const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
if (!projectId || !storageBucket) throw new Error('Firebase configuration is required');
const app = initializeApp({ projectId, storageBucket, ...(process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY ? {
    credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g,'\n') }),
} : {}) });
const localSettings = await readBackupSettings();
const server = createTrainingCycleHelper({ auth: getAuth(), destination: localSettings.destination, appOrigin, apiOrigin, db: getFirestore(app), bucket: getStorage(app).bucket(),
    verifyRecovery: async (folder, manifestSha256, requireHistoricalInputs) => {
        await verifyArchivedReport(await readVerifiedCycleSnapshot(folder, manifestSha256), requireHistoricalInputs);
    },
});
server.on('error', error => { console.error('Training cycle helper could not start:', error.code ?? 'START_FAILED'); process.exitCode = 1; });
server.listen(3192, '127.0.0.1', () => console.log('Training cycle helper ready on loopback port 3192. No backup or deletion runs at startup.'));
