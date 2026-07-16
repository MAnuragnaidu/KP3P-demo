import fs from 'fs';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import { patientCreateDataFromBody } from '@/lib/patient-create-data';
import { getErrorMessage } from '@/lib/get-error-message';
import { createPatient } from '@/lib/patient-repository';
import { getAppSession } from '@/lib/auth/session';
import { getDataProvider } from '@/lib/data-provider';
import { findUserIdByAuthUserId } from '@/lib/user-repository';

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const session = await getAppSession();
    if (!session.isAuthenticated) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const userId = parseInt(session.userId ?? '', 10);
    const raw: unknown = await req.json();
    if (!isRecord(raw)) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const isSupabase = getDataProvider() === 'supabase';
    const linkedUserId =
      isSupabase && session.userId
        ? await findUserIdByAuthUserId(session.userId)
        : Number.isFinite(userId)
          ? userId
          : null;

    const created = await createPatient(patientCreateDataFromBody(raw), {
      authUserId: isSupabase ? session.userId : null,
      legacyUserId: linkedUserId ?? undefined,
    });

    const snapshot = {
      ...raw,
      id: created.id,
      userId: linkedUserId ?? undefined,
      createdAt: created.createdAt,
    };
    const filePath = path.join(process.cwd(), 'submissions.json');
    let submissions: unknown[] = [];
    if (fs.existsSync(filePath)) {
      const parsed: unknown = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      submissions = Array.isArray(parsed) ? parsed : [];
    }
    submissions.push(snapshot);
    fs.writeFileSync(filePath, JSON.stringify(submissions, null, 2));

    return NextResponse.json({ success: true, patientId: created.id });
  } catch (error: unknown) {
    console.error('Submission error:', error);
    return NextResponse.json(
      { error: 'Failed to submit form: ' + getErrorMessage(error) },
      { status: 500 },
    );
  }
}
