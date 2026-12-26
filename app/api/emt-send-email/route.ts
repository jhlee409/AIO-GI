import { NextRequest } from 'next/server';
import { handleSimulatorResultMailStatus } from '@/lib/simulator-email-guard';

export async function POST(request: NextRequest) {
    return handleSimulatorResultMailStatus(request, 'EMT');
}
