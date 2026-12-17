import fs from 'node:fs/promises';
import path from 'node:path';
import { verifyCycleBackup } from '../lib/training-cycle-backup.ts';
const folder = process.argv[2];
if (process.argv.length !== 3 || !folder || !path.isAbsolute(folder)) throw new Error('Provide the absolute path of one cycle backup folder.');
const receipt = JSON.parse(await fs.readFile(path.join(folder, '백업검증완료.json'), 'utf8'));
if (receipt.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(receipt.manifestSha256)) throw new Error('Invalid backup verification receipt');
const manifest = await verifyCycleBackup(folder, receipt.manifestSha256);
console.log(JSON.stringify({ verified: true, label: manifest.label, originalRecords: manifest.entries.length,
    reportAndMetadataFiles: manifest.reportFiles.length, createdAt: manifest.createdAt }));
