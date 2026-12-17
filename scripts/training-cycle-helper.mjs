import path from 'node:path';
import { fileURLToPath } from 'node:url';
import env from '@next/env';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { createTrainingCycleHelper } from '../lib/training-cycle-helper.ts';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--app-origin')) throw new Error('Only --app-origin ORIGIN is supported');
const appOrigin = args[1] ?? 'https://amcgi-bulletin.web.app';
env.loadEnvConfig(root);
const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
if (!projectId || !storageBucket) throw new Error('Firebase configuration is required');
const app = initializeApp({ projectId, storageBucket, ...(process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY ? {
    credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g,'\n') }),
} : {}) });
const server = createTrainingCycleHelper({ appOrigin, db: getFirestore(app), bucket: getStorage(app).bucket() });
server.on('error', error => { console.error('Training cycle helper could not start:', error.code ?? 'START_FAILED'); process.exitCode = 1; });
server.listen(3192, '127.0.0.1', () => console.log('Training cycle helper ready on loopback port 3192. No backup or deletion runs at startup.'));
