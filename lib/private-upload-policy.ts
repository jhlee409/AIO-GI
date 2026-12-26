import { VIDEO_UPLOAD_PATHS, type VideoUploadType } from './video-upload-utils.ts';

export const UPLOAD_LIMITS = { EMT: 60, MT: 200, SHT: 200, LHT: 100, content: 500 } as const;
export type UploadScope = VideoUploadType | 'content';
export type ContentMedia = 'image' | 'video' | 'document';
export const UPLOAD_COLLECTION = 'admin_jobs/private_uploads/upload_intents';
export const validUploadId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
export const validContentMedia = (value: unknown): value is ContentMedia => ['image','video','document'].includes(String(value));
export const safeNamePart = (value: string) => value.replace(/[\\/\x00-\x1f]/g, '_').trim();
const allowedVideo = /^(?:avi|mp4|mpeg4|m4v)$/i;
const allVideo = /^(?:avi|mp4|mpeg4|m4v|mov|mkv|webm|wmv|mpeg|mpg|m2ts|mxf|3gp|flv|ogv|ts)$/i;
export function uploadFileSpec(scope: unknown, fileName: unknown, size: unknown, mime: unknown, media: unknown) {
    if (typeof scope !== 'string' || !Object.hasOwn(UPLOAD_LIMITS, scope) || typeof fileName !== 'string' ||
        !fileName || fileName.length > 250 || /[\\/\x00-\x1f]/.test(fileName) || typeof size !== 'number' ||
        !Number.isSafeInteger(size) || size <= 0 || size > UPLOAD_LIMITS[scope as UploadScope] * 1024 * 1024) return null;
    const extension = fileName.split('.').at(-1)?.toLowerCase() || '';
    const type = typeof mime === 'string' && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mime) ? mime.toLowerCase() : '';
    if (scope !== 'content') {
        if (!allowedVideo.test(extension) || (scope === 'EMT' && !/^(avi|mp4)$/.test(extension))) return null;
        const contentType = extension === 'avi' ? 'video/x-msvideo' : extension === 'mpeg4' ? 'video/mpeg4' : 'video/mp4';
        return { scope: scope as UploadScope, extension, contentType, size, media: null };
    }
    if (!validContentMedia(media)) return null;
    const valid = media === 'video' ? allVideo.test(extension) && type.startsWith('video/')
        : media === 'image' ? /^(?:png|jpe?g|gif|webp|bmp|tiff?|avif|svg|ico|heic|heif)$/.test(extension) && type.startsWith('image/')
        : /^(?:pdf|docx?)$/.test(extension);
    if (!valid) return null;
    const contentType = media !== 'document' ? type : extension === 'pdf' ? 'application/pdf' :
        extension === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/msword';
    return { scope: 'content' as const, extension, contentType, size, media };
}
export function isSubmissionVideoPath(path: string) {
    if (!path || path.includes('\\') || path.split('/').some(p=>!p || p==='.' || p==='..')) return false;
    return Object.values(VIDEO_UPLOAD_PATHS).some(prefix => path.startsWith(prefix + '/') && path.slice(prefix.length + 1).indexOf('/') === -1) &&
        allVideo.test(path.split('.').at(-1) || '');
}
export function isContentObjectPath(path: string, media: ContentMedia) {
    return path.startsWith('contents/' + media + '/') && /^[^/\\\x00-\x1f]+$/.test(path.slice(('contents/' + media + '/').length)) &&
        !path.split('/').some(part => part === '.' || part === '..');
}
