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

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
    }

    if (email.toLowerCase() !== ADMIN_LOGIN_EMAIL) {
      return NextResponse.json({ error: 'Invalid username.' }, { status: 401 });
    }

    if (getDataProvider() === 'supabase') {
      const supabase = getSupabaseAuthClientForServer();
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error || !data.user) {
        return NextResponse.json(
          { error: 'Incorrect password. Please try again.' },
          { status: 401 },
        );
      }
      const role =
        (data.user.email ?? '').toLowerCase() === ADMIN_LOGIN_EMAIL
          ? ('ADMIN' as const)
          : ('PATIENT' as const);
      const user = {
        id: data.user.id,
        email: data.user.email ?? email,
        name:
          (typeof data.user.user_metadata?.name === 'string'
            ? data.user.user_metadata.name
            : 'admin'),
        role,
      };
      await upsertUserFromAuthIdentity({
        authUserId: data.user.id,
        email: user.email,
        name: user.name,
        role,
      });
      if (data.session) {
        await writeSupabaseSessionCookies(data.session);
      }
      const cookieStore = await cookies();
      setLegacySessionCookies(cookieStore, data.user.id, role);
      return NextResponse.json({ user });
    }

    if (password !== VALID_LOGIN_PASSWORD) {
      return NextResponse.json(
        { error: 'Incorrect password. Please try again.' },
        { status: 401 },
      );
    }

    const user = {
      id: Math.floor(Math.random() * 1000000),
      email: ADMIN_LOGIN_EMAIL,
      name: 'admin',
      role: 'ADMIN' as const,
    };

    const cookieStore = await cookies();
    setLegacySessionCookies(cookieStore, user.id.toString(), user.role);

    return NextResponse.json({ user });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
