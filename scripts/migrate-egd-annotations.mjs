import env from '@next/env';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { migrateF1Annotations } from '../lib/egd-annotation-store.ts';

const args = process.argv.slice(2);
if (args.some(arg => arg !== '--apply' && !arg.startsWith('--project='))) {
    throw new Error('Usage: node --experimental-strip-types scripts/migrate-egd-annotations.mjs [--apply --project=PROJECT_ID]');
}
env.loadEnvConfig(process.cwd());
const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
if (!projectId || !storageBucket) throw new Error('Firebase project and Storage bucket must be configured.');
const apply = args.includes('--apply');
if (apply && !args.includes('--project=' + projectId)) throw new Error('Apply requires --project=' + projectId);
const app = initializeApp({
    projectId, storageBucket,
    ...(process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY ? {
        credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') }),
    } : {}),
});
try {
    const report = await migrateF1Annotations(getFirestore(app), getStorage(app).bucket(), apply);
    console.log(JSON.stringify({ projectId, mode: apply ? 'apply' : 'dry-run', ...report }, null, 2));
    if (report.unavailable.length || report.conflicts.length || report.invalid.length) process.exitCode = 2;
} finally {
    await getFirestore(app).terminate();
}
