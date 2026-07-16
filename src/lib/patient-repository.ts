import { prisma } from '@/lib/prisma';
import { getDataProvider } from '@/lib/data-provider';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import {
  getSupabaseAccessTokenFromCookies,
  getSupabaseRlsClientForServer,
} from '@/lib/supabase/server-auth';
import type { PatientWithUser } from '@/types/assessment-form';

export type AdminPatientRow = {
  id: number;
  createdAt: string;
  name: string;
  mrn: string;
  patientEmail: string;
  submitterEmail: string | null;
  contactPhone: string;
  primaryDiagnosis: string;
  currentDiseaseActivity: string;
  currentAge: number;
  assessmentComplete: boolean;
};

type SupabasePatientRow = {
  id: number;
  userId: number | null;
  createdAt: string;
  name: string;
  mrn: string;
  email: string;
  contactPhone: string;
  primaryDiagnosis: string;
  currentDiseaseActivity: string;
  currentAge: number;
  assessmentComplete: boolean | null;
};

type SupabaseUserRow = {
  id: number;
  email: string;
  name: string;
  role: string;
  password: string;
  createdAt: string;
  updatedAt: string;
};

type PrismaCreateData = Parameters<typeof prisma.patient.create>[0]['data'];
type PrismaUpdateData = Parameters<typeof prisma.patient.update>[0]['data'];

export type CreatedPatientRecord = {
  id: number;
  createdAt: string;
};

type CreatePatientOptions = {
  authUserId?: string | null;
  legacyUserId?: number;
};

function toSupabaseRowData(data: PrismaCreateData | PrismaUpdateData): Record<string, unknown> {
  return JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
}

async function getAdminPatientsViaPrisma(): Promise<AdminPatientRow[]> {
  const patients = await prisma.patient.findMany({
    orderBy: { createdAt: 'desc' },
    include: { user: true },
  });

  return patients.map((p) => ({
    id: p.id,
    createdAt: p.createdAt.toISOString(),
    name: p.name,
    mrn: p.mrn,
    patientEmail: p.email,
    submitterEmail: p.user?.email ?? null,
    contactPhone: p.contactPhone,
    primaryDiagnosis: p.primaryDiagnosis,
    currentDiseaseActivity: p.currentDiseaseActivity,
    currentAge: p.currentAge,
    assessmentComplete: p.assessmentComplete === true,
  }));
}

async function getAdminPatientsViaSupabase(): Promise<AdminPatientRow[]> {
  const accessToken = await getSupabaseAccessTokenFromCookies();
  const supabase = accessToken
    ? getSupabaseRlsClientForServer(accessToken)
    : getSupabaseAdminClient();

  const { data: patients, error: patientsError } = await supabase
    .from('Patient')
    .select(
      'id,userId,createdAt,name,mrn,email,contactPhone,primaryDiagnosis,currentDiseaseActivity,currentAge,assessmentComplete',
    )
    .order('createdAt', { ascending: false });

  if (patientsError) {
    throw new Error(`Supabase Patient query failed: ${patientsError.message}`);
  }

  const rows = (patients ?? []) as SupabasePatientRow[];
  const userIds = [...new Set(rows.map((r) => r.userId).filter((v): v is number => Number.isFinite(v)))];

  let submitterEmailByUserId = new Map<number, string>();
  if (userIds.length > 0) {
    const { data: users, error: usersError } = await supabase
      .from('User')
      .select('id,email')
      .in('id', userIds);

    if (usersError) {
      throw new Error(`Supabase User query failed: ${usersError.message}`);
    }

    submitterEmailByUserId = new Map(
      (users ?? []).map((u) => [u.id as number, String(u.email ?? '')]),
    );
  }

  return rows.map((p) => ({
    id: p.id,
    createdAt: p.createdAt,
    name: p.name,
    mrn: p.mrn,
    patientEmail: p.email,
    submitterEmail:
      typeof p.userId === 'number'
        ? submitterEmailByUserId.get(p.userId) ?? null
        : null,
    contactPhone: p.contactPhone,
    primaryDiagnosis: p.primaryDiagnosis,
    currentDiseaseActivity: p.currentDiseaseActivity,
    currentAge: p.currentAge,
    assessmentComplete: p.assessmentComplete === true,
  }));
}

export async function getAdminPatients(): Promise<AdminPatientRow[]> {
  return getDataProvider() === 'supabase'
    ? getAdminPatientsViaSupabase()
    : getAdminPatientsViaPrisma();
}

async function createPatientViaPrisma(
  data: PrismaCreateData,
): Promise<CreatedPatientRecord> {
  const created = await prisma.patient.create({ data });
  return {
    id: created.id,
    createdAt: created.createdAt.toISOString(),
  };
}

async function createPatientViaSupabase(
  data: PrismaCreateData,
  options?: CreatePatientOptions,
): Promise<CreatedPatientRecord> {
  const accessToken = await getSupabaseAccessTokenFromCookies();
  const supabase = accessToken
    ? getSupabaseRlsClientForServer(accessToken)
    : getSupabaseAdminClient();
  const payload = toSupabaseRowData(data);
  if (options?.authUserId) payload.authUserId = options.authUserId;
  if (Number.isFinite(options?.legacyUserId))
    payload.userId = options?.legacyUserId;
  const nowIso = new Date().toISOString();
  if (!payload.createdAt) payload.createdAt = nowIso;
  if (!payload.updatedAt) payload.updatedAt = nowIso;

  const { data: created, error } = await supabase
    .from('Patient')
    .insert(payload)
    .select('id,createdAt')
    .single();

  if (error) {
    throw new Error(`Supabase Patient insert failed: ${error.message}`);
  }

  return {
    id: Number(created?.id),
    createdAt:
      typeof created?.createdAt === 'string'
        ? created.createdAt
        : new Date().toISOString(),
  };
}

export async function createPatient(
  data: PrismaCreateData,
  options?: CreatePatientOptions,
): Promise<CreatedPatientRecord> {
  return getDataProvider() === 'supabase'
    ? createPatientViaSupabase(data, options)
    : createPatientViaPrisma(data);
}

async function updatePatientByIdViaPrisma(
  patientId: number,
  data: PrismaUpdateData,
): Promise<Record<string, unknown>> {
  const updated = await prisma.patient.update({
    where: { id: patientId },
    data,
  });
  return updated as unknown as Record<string, unknown>;
}

async function updatePatientByIdViaSupabase(
  patientId: number,
  data: PrismaUpdateData,
): Promise<Record<string, unknown>> {
  const accessToken = await getSupabaseAccessTokenFromCookies();
  const supabase = accessToken
    ? getSupabaseRlsClientForServer(accessToken)
    : getSupabaseAdminClient();
  const payload = toSupabaseRowData(data);
  if (!payload.updatedAt) payload.updatedAt = new Date().toISOString();

  const { data: updated, error } = await supabase
    .from('Patient')
    .update(payload)
    .eq('id', patientId)
    .select('*')
    .single();

  if (error) {
    throw new Error(`Supabase Patient update failed: ${error.message}`);
  }

  return (updated ?? {}) as Record<string, unknown>;
}

export async function updatePatientById(
  patientId: number,
  data: PrismaUpdateData,
): Promise<Record<string, unknown>> {
  return getDataProvider() === 'supabase'
    ? updatePatientByIdViaSupabase(patientId, data)
    : updatePatientByIdViaPrisma(patientId, data);
}

async function deletePatientByIdViaPrisma(patientId: number): Promise<void> {
  await prisma.patient.delete({
    where: { id: patientId },
  });
}

async function deletePatientByIdViaSupabase(patientId: number): Promise<void> {
  const accessToken = await getSupabaseAccessTokenFromCookies();
  const supabase = accessToken
    ? getSupabaseRlsClientForServer(accessToken)
    : getSupabaseAdminClient();
  const { error } = await supabase.from('Patient').delete().eq('id', patientId);
  if (error) {
    throw new Error(`Supabase Patient delete failed: ${error.message}`);
  }
}

export async function deletePatientById(patientId: number): Promise<void> {
  return getDataProvider() === 'supabase'
    ? deletePatientByIdViaSupabase(patientId)
    : deletePatientByIdViaPrisma(patientId);
}

async function findPatientByIdViaPrisma(
  patientId: number,
): Promise<{ id: number } | null> {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { id: true },
  });
  return patient ? { id: patient.id } : null;
}

async function findPatientByIdViaSupabase(
  patientId: number,
): Promise<{ id: number } | null> {
  const accessToken = await getSupabaseAccessTokenFromCookies();
  const supabase = accessToken
    ? getSupabaseRlsClientForServer(accessToken)
    : getSupabaseAdminClient();
  const { data, error } = await supabase
    .from('Patient')
    .select('id')
    .eq('id', patientId)
    .maybeSingle();

  if (error) {
    throw new Error(`Supabase Patient lookup failed: ${error.message}`);
  }

  return data?.id ? { id: Number(data.id) } : null;
}

export async function findPatientById(
  patientId: number,
): Promise<{ id: number } | null> {
  return getDataProvider() === 'supabase'
    ? findPatientByIdViaSupabase(patientId)
    : findPatientByIdViaPrisma(patientId);
}

async function getPatientWithUserByIdViaPrisma(
  patientId: number,
): Promise<PatientWithUser | null> {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    include: { user: true },
  });
  return patient;
}

async function getPatientWithUserByIdViaSupabase(
  patientId: number,
): Promise<PatientWithUser | null> {
  const accessToken = await getSupabaseAccessTokenFromCookies();
  const supabase = accessToken
    ? getSupabaseRlsClientForServer(accessToken)
    : getSupabaseAdminClient();

  const { data: patient, error: patientError } = await supabase
    .from('Patient')
    .select('*')
    .eq('id', patientId)
    .maybeSingle();

  if (patientError) {
    throw new Error(`Supabase Patient fetch failed: ${patientError.message}`);
  }
  if (!patient) return null;

  let user: SupabaseUserRow | null = null;
  const userId =
    typeof patient.userId === 'number' ? patient.userId : null;
  if (userId !== null) {
    const { data: userRow, error: userError } = await supabase
      .from('User')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (userError) {
      throw new Error(`Supabase User fetch failed: ${userError.message}`);
    }
    user = (userRow as SupabaseUserRow | null) ?? null;
  }

  return {
    ...patient,
    user,
  } as PatientWithUser;
}

export async function getPatientWithUserById(
  patientId: number,
): Promise<PatientWithUser | null> {
  return getDataProvider() === 'supabase'
    ? getPatientWithUserByIdViaSupabase(patientId)
    : getPatientWithUserByIdViaPrisma(patientId);
}
