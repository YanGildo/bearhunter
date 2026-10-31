// Acesso aos dados de usuários para a página Admin (perfis e exclusão).
// Sem Supabase configurado (modo local), cada função devolve null e a página não faz nada.
import { supabase, type Profile } from './supabase';

export interface Result<T> {
  data: T | null;
  error: string | null;
}

export async function listProfiles(): Promise<Result<Profile[]> | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
  return { data: (data as Profile[] | null) ?? null, error: error?.message ?? null };
}

export async function updateProfile(id: string, patch: Partial<Profile>): Promise<Result<null> | null> {
  if (!supabase) return null;
  const { error } = await supabase.from('profiles').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
  return { data: null, error: error?.message ?? null };
}

/** Exclui login, perfil e configurações (função admin_delete_user do SQL 002_admin.sql). */
export async function deleteUser(id: string): Promise<Result<null> | null> {
  if (!supabase) return null;
  const { error } = await supabase.rpc('admin_delete_user', { target: id });
  return { data: null, error: error?.message ?? null };
}
