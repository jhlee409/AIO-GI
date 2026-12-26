import { NextRequest } from 'next/server';
import { handleSimulatorUpload } from '@/lib/simulator-upload-handler';

export const maxDuration = 60;
export function POST(request: NextRequest) {
    return handleSimulatorUpload(request, 'SHT');
}
