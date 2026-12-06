import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const sources = new Map([
    ['menu', '1. functional test menu image.png'],
    ['egd', '2. EGD image.png'],
    ['manometry', '3. Esophageal manometry image.png'],
    ['ph', '4. 24hr pH monitoring result image.png'],
    ['assignment', '5. case image.png'],
]);

export async function GET(_request: Request, { params }: { params: Promise<{ image: string }> }) {
    const folder = process.env.PBL_STRETTA_SOURCE_DIR;
    if (process.env.NODE_ENV !== 'development' || !folder) return new Response(null, { status: 404 });
    const fileName = sources.get((await params).image);
    if (!fileName) return new Response(null, { status: 404 });
    try {
        const image = await readFile(join(folder, fileName));
        return new Response(new Uint8Array(image), {
            headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
        });
    } catch {
        return new Response(null, { status: 404 });
    }
}
