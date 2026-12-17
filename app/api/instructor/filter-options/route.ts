/**
 * API Route: Get Filter Options
 * Gets unique hospitals and positions from users collection
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireInstructor } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { getReportLearners } from '@/lib/report-learners';
import { getErrorDetails } from '@/lib/error-handler';

export async function GET(request: NextRequest) {
    const access = await requireInstructor(request);
    if (access instanceof NextResponse) return access;
    try {
        const learners = await getReportLearners(getAdminDb());
        const hospitals = new Set<string>();
        const positions = new Set<string>();

        const ALL_POSITIONS = ['R3', 'F1', 'F2'];
        ALL_POSITIONS.forEach(p => positions.add(p));

        const f2Variants = ['F2', 'F2D', 'F2C', 'FCD'];
        learners.forEach(data => {
            const hospital = String(data['병원'] || data['병원명'] || data['hospital'] || '').trim();
            if (!access.isAdmin && hospital !== access.hospital) return;
            const position = String(data['직위'] || data['position'] || '').trim();
            if (hospital) hospitals.add(hospital);
            if (position) positions.add(f2Variants.includes(position.toUpperCase()) ? 'F2' : position);
        });

        return NextResponse.json({
            hospitals: Array.from(hospitals).sort(),
            positions: Array.from(positions).sort(),
        });
    } catch (error) {
        console.error('Error fetching filter options:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to fetch filter options' },
            { status: 500 }
        );
    }
}

