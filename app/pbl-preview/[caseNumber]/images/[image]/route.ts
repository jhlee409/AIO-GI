import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NextRequest } from 'next/server';
import { getPblF2Case } from '@/components/pbl/pbl-f2-cases';
import { localPblDirectory, readPblCatalog } from '@/lib/pbl-f2-publication';

export async function GET(request: NextRequest, { params }: { params: Promise<{ caseNumber: string; image: string }> }) {
    const root = process.env.PBL_F2_SOURCE_DIR;
    const local = localPblDirectory(request);
    if (!root || !local) return new Response(null, { status: 404 });
    const { caseNumber, image } = await params;
    const lesson = getPblF2Case(caseNumber);
    const source = lesson?.steps.flatMap(step => step.images ?? []).find(asset => asset.id === image)?.localFile;
    if (!lesson || !source) return new Response(null, { status: 404 });
    try {
        const entry = (await readPblCatalog(local)).entries[caseNumber];
        if (entry?.active === false || entry?.revision) return new Response(null, { status: 404 });
        const bytes = await readFile(join(root, lesson.sourceFolder, source));
        return new Response(new Uint8Array(bytes), {
            headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
        });
    } catch {
        return new Response(null, { status: 404 });
    }
}
