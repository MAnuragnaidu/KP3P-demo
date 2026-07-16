import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { ADMIN_LOGIN_EMAIL, VALID_LOGIN_PASSWORD } from '@/lib/auth-credentials';
import { getDataProvider } from '@/lib/data-provider';
import {
  getSupabaseAuthClientForServer,
  writeSupabaseSessionCookies,
} from '@/lib/supabase/server-auth';
import { upsertUserFromAuthIdentity } from '@/lib/user-repository';

export const runtime = 'nodejs';

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function setLegacySessionCookies(
  cookieStore: Awaited<ReturnType<typeof cookies>>,
  userId: string,
  role: 'ADMIN' | 'PATIENT',
): void {
  cookieStore.set('userId', userId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 7,
    path: '/',
  });

  cookieStore.set('userRole', role, {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 7,
    path: '/',
  });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const raw: unknown = await req.json();
    if (!isRecord(raw)) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    const email = typeof raw.email === 'string' ? raw.email.trim() : '';
    const password = typeof raw.password === 'string' ? raw.password : '';
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';

    if (!email || !password || !name) {
      return NextResponse.json({ error: 'Name, Email, and password are required' }, { status: 400 });
    }

    if (password !== VALID_LOGIN_PASSWORD) {
      return NextResponse.json(
        { error: 'Incorrect password. Please try again.' },
        { status: 401 },
      );
    }

    const role = email.toLowerCase() === ADMIN_LOGIN_EMAIL ? 'ADMIN' : 'PATIENT';

    if (getDataProvider() === 'supabase') {
      const supabase = getSupabaseAuthClientForServer();
      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { name, role },
        },
      });
      if (signUpError) {
        return NextResponse.json({ error: signUpError.message }, { status: 400 });
      }

      const { data: signInData, error: signInError } =
        await supabase.auth.signInWithPassword({ email, password });
      if (signInError || !signInData.user) {
        return NextResponse.json(
          { error: signInError?.message ?? 'Could not create session after signup.' },
          { status: 400 },
        );
      }

      const user = {
        id: signInData.user.id,
        email: signInData.user.email ?? email,
        name,
        role,
      };
      await upsertUserFromAuthIdentity({
        authUserId: signInData.user.id,
        email: user.email,
        name,
        role,
      });
      if (signInData.session) {
        await writeSupabaseSessionCookies(signInData.session);
      }

      const cookieStore = await cookies();
      setLegacySessionCookies(cookieStore, signInData.user.id, role);
      return NextResponse.json({ user });
    }

    const user = {
      id: Math.floor(Math.random() * 1000000),
      email,
      name,
      role,
    };

    const cookieStore = await cookies();
    setLegacySessionCookies(cookieStore, user.id.toString(), role);

    return NextResponse.json({ user });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
