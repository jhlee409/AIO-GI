import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import {
    EMT_IMAGE_POLICY_ID, EMT_IMAGE_MAX_BYTES, EMT_IMAGE_MAX_PIXELS,
    EMT_IMAGE_BATCH_COUNT, EmtImageRuleViolation,
    type EmtImageValidationSummary,
} from './emt-image-policy';

const RECEIPT_TTL_MS = 30 * 60 * 1000;
function fail(): never { throw new EmtImageRuleViolation(); }
const hex = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const session = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);

export class EmtImageCheckUnavailable extends Error {}

function signingKey(): Buffer {
    const secret = process.env.EMT_IMAGE_VALIDATION_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32) throw new EmtImageCheckUnavailable('Image checker is unavailable');
    return createHmac('sha256', Buffer.from(secret)).update('aio-gi/emt-image-receipt/v1').digest();
}

interface Context {
    uid: string;
    version: 'EMT' | 'EMT-L';
    videoPath: string;
    count: number;
}

export interface EmtImageFingerprint {
    width: number;
    height: number;
    information: string;
    informationBits: string;
    viewport: string;
}

interface Envelope extends Context {
    policyId: string;
    sessionId: string;
    issuedAt: number;
    expiresAt: number;
    kind: 'batch' | 'submission';
    start?: number;
    images?: EmtImageFingerprint[];
    digest?: string;
}

function sign(payload: Envelope): string {
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return encoded + '.' + createHmac('sha256', signingKey()).update(encoded).digest('base64url');
}

function verify(value: unknown, expected: Context, kind: Envelope['kind'], now: number): Envelope {
    if (typeof value !== 'string' || value.length > 64 * 1024) fail();
    const parts = value.split('.');
    if (parts.length !== 2 || !parts.every(p => /^[A-Za-z0-9_-]+$/.test(p))) fail();
    const wanted = createHmac('sha256', signingKey()).update(parts[0]).digest();
    const given = Buffer.from(parts[1], 'base64url');
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) fail();
    let data: Envelope;
    try { data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); } catch { return fail(); }
    if (!data || data.kind !== kind || data.policyId !== EMT_IMAGE_POLICY_ID || !session(data.sessionId)
        || data.uid !== expected.uid || data.version !== expected.version || data.videoPath !== expected.videoPath
        || data.count !== expected.count || !Number.isSafeInteger(data.count) || data.count < 1 || data.count > 66
        || !Number.isSafeInteger(data.issuedAt) || !Number.isSafeInteger(data.expiresAt)
        || data.issuedAt > now + 5000 || data.expiresAt <= now
        || data.expiresAt - data.issuedAt !== RECEIPT_TTL_MS) fail();
    return data;
}

/** No OCR: compare the fixed display pixels inside the left quarter.
 * Reference frame: 640x480. Omit capture date/time/SCV (y=140..250),
 * and the reference viewport's sloping left border with an 8px guard.
 */
export function fixedInformationRowWidth(width: number, height: number, row: number): number {
    const y = row * 480 / height;
    if (y >= 140 && y < 250) return 0;
    let photoLeft = 640;
    if (y >= 35 && y < 95) photoLeft = 190 - (y - 35) * 52 / 60;
    else if (y >= 95 && y < 385) photoLeft = 138;
    else if (y >= 385 && y < 443) photoLeft = 138 + (y - 385) * 52 / 58;
    return Math.max(0, Math.min(Math.floor(width / 4), Math.floor((photoLeft - 8) * width / 640)));
}

function blinkingStatus(width: number, height: number, x: number, y: number): boolean {
    const sx = x * 640 / width, sy = y * 480 / height;
    return sx >= 128 && sx < 144 && sy >= 30 && sy < 52;
}

function informationHash(bits: Buffer, width: number, height: number): string {
    return createHash('sha256').update(`${EMT_IMAGE_POLICY_ID}:${width}:${height}:info:`).update(bits).digest('hex');
}

function decodeInformation(entry: EmtImageFingerprint): Buffer {
    const length = Math.ceil(Math.floor(entry.width / 4) * entry.height / 8);
    if (typeof entry.informationBits !== 'string' || entry.informationBits.length > 32768
        || !/^[A-Za-z0-9_-]+$/.test(entry.informationBits)) fail();
    let bits: Buffer;
    try { bits = inflateRawSync(Buffer.from(entry.informationBits, 'base64url'), { maxOutputLength: length }); }
    catch { return fail(); }
    if (bits.length !== length || informationHash(bits, entry.width, entry.height) !== entry.information) fail();
    return bits;
}

function matchesInformationBits(a: Buffer, b: Buffer, width: number, height: number): boolean {
    if (a.equals(b)) return true;
    const quarter = Math.floor(width / 4), pixels = quarter * height;
    const at = (bits: Buffer, x: number, y: number): boolean => {
        const index = y * quarter + x;
        return !!(bits[index >> 3] & (1 << (index & 7)));
    };
    const rx = Math.max(1, Math.round(width / 640)), ry = Math.max(1, Math.round(height / 480));
    const nearby = (bits: Buffer, x: number, y: number): boolean => {
        for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && nx < quarter && ny >= 0 && ny < height && at(bits, nx, ny)) return true;
        }
        return false;
    };
    // Black background cannot violate either direction of the glyph tolerance.
    for (let byte = 0; byte < a.length; byte++) {
        const foreground = a[byte] | b[byte];
        if (!foreground) continue;
        for (let bit = 0; bit < 8; bit++) {
            const mask = 1 << bit, index = byte * 8 + bit;
            if (!(foreground & mask) || index >= pixels) continue;
            const x = index % quarter, y = Math.floor(index / quarter);
            if (((a[byte] & mask) && !nearby(b, x, y)) || ((b[byte] & mask) && !nearby(a, x, y))) return false;
        }
    }
    return true;
}

/** A one-reference-pixel glyph edge tolerance removes capture noise, without OCR. */
export function matchesEmtFixedInformation(first: EmtImageFingerprint, image: EmtImageFingerprint): boolean {
    if (first.width !== image.width || first.height !== image.height) return false;
    return matchesInformationBits(decodeInformation(first), decodeInformation(image), first.width, first.height);
}

export async function fingerprintEmtImage(bytes: Buffer): Promise<EmtImageFingerprint> {
    if (!bytes.length || bytes.length > EMT_IMAGE_MAX_BYTES
        || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) fail();
    try {
        const image = sharp(bytes, { limitInputPixels: EMT_IMAGE_MAX_PIXELS, failOn: 'warning', animated: false });
        const metadata = await image.metadata();
        if (metadata.format !== 'png' || (metadata.pages || 1) !== 1) fail();
        const { data, info } = await image.flatten({ background: '#000000' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
        const { width, height, channels } = info;
        if (width < 160 || height < 120 || width * height > EMT_IMAGE_MAX_PIXELS || channels !== 3) fail();
        const viewport = createHash('sha256').update(`${EMT_IMAGE_POLICY_ID}:${width}:${height}:view:`);
        const quarter = Math.floor(width / 4);
        const bits = Buffer.alloc(Math.ceil(quarter * height / 8));
        for (let y = 0; y < height; y++) {
            const offset = y * width * 3;
            const end = fixedInformationRowWidth(width, height, y);
            for (let x = 0; x < end; x++) {
                const p = offset + x * 3;
                if (!blinkingStatus(width, height, x, y) && Math.min(data[p], data[p + 1], data[p + 2]) >= 140) {
                    const index = y * quarter + x;
                    bits[index >> 3] |= 1 << (index & 7);
                }
            }
            viewport.update(data.subarray(offset + quarter * 3, offset + width * 3));
        }
        const compressed = deflateRawSync(bits);
        if (compressed.length > 24 * 1024) fail();
        return { width, height, information: informationHash(bits, width, height),
            informationBits: compressed.toString('base64url'), viewport: viewport.digest('hex') };
    } catch (error) {
        if (error instanceof EmtImageRuleViolation) throw error;
        return fail();
    }
}

export function createEmtImageBatchReceipt(
    context: Context, sessionId: string, start: number, images: EmtImageFingerprint[], now = Date.now(),
): string {
    if (!session(sessionId) || !Number.isSafeInteger(start) || start < 0 || !images.length
        || images.length > EMT_IMAGE_BATCH_COUNT || start + images.length > context.count) fail();
    return sign({ ...context, policyId: EMT_IMAGE_POLICY_ID, sessionId, kind: 'batch', start, images,
        issuedAt: now, expiresAt: now + RECEIPT_TTL_MS });
}

export function finalizeEmtImageReceipts(receipts: unknown, context: Context, now = Date.now()): string {
    if (!Array.isArray(receipts) || !receipts.length || receipts.length > 66) fail();
    const slots = new Map<number, EmtImageFingerprint>();
    let sessionId = '';
    let expiresAt = now + RECEIPT_TTL_MS;
    for (const receipt of receipts) {
        const batch = verify(receipt, context, 'batch', now);
        if (sessionId && batch.sessionId !== sessionId) fail();
        sessionId = batch.sessionId;
        expiresAt = Math.min(expiresAt, batch.expiresAt);
        if (!Number.isSafeInteger(batch.start) || batch.start! < 0 || !Array.isArray(batch.images)
            || !batch.images.length || batch.images.length > EMT_IMAGE_BATCH_COUNT) fail();
        for (let i = 0; i < batch.images.length; i++) {
            const index = batch.start! + i, image = batch.images[i];
            if (index >= context.count || slots.has(index) || !image || !hex(image.information) || !hex(image.viewport)
                || !Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height)
                || image.width < 160 || image.height < 120 || image.width * image.height > EMT_IMAGE_MAX_PIXELS) fail();
            slots.set(index, image);
        }
    }
    if (slots.size !== context.count) fail();
    const images = Array.from({ length: context.count }, (_, i) => slots.get(i) || fail());
    const first = images[0];
    const firstBits = decodeInformation(first);
    const unique = new Set<string>();
    for (const image of images) {
        if (image.width !== first.width || image.height !== first.height || !matchesInformationBits(firstBits, image === first ? firstBits : decodeInformation(image), first.width, first.height)
            || unique.has(image.viewport)) fail();
        unique.add(image.viewport);
    }
    const digest = createHash('sha256').update(JSON.stringify(images)).digest('hex');
    return sign({ ...context, policyId: EMT_IMAGE_POLICY_ID, sessionId, kind: 'submission', digest,
        issuedAt: expiresAt - RECEIPT_TTL_MS, expiresAt });
}

export function verifyEmtImageSubmission(value: unknown, context: Context, now = Date.now()): EmtImageValidationSummary {
    const data = verify(value, context, 'submission', now);
    if (!hex(data.digest)) fail();
    return { policyId: EMT_IMAGE_POLICY_ID, count: data.count, sessionId: data.sessionId, checkedAt: data.issuedAt, digest: data.digest };
}

export function emtImageJobId(uid: string, sessionId: string): string {
    return 'emt-' + createHash('sha256').update(uid + ':' + sessionId).digest('hex').slice(0, 32);
}
