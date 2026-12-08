import { createClient } from "@supabase/supabase-js";

const config = import.meta.env ?? {};
export const supabaseUrl = config.VITE_SUPABASE_URL?.trim() ?? "";
const supabaseAnonKey = config.VITE_SUPABASE_ANON_KEY?.trim() ?? "";
export const hasSupabaseConfig = Boolean(supabaseUrl && supabaseAnonKey);
export const hasPartialSupabaseConfig = Boolean(supabaseUrl || supabaseAnonKey) && !hasSupabaseConfig;
export const supabase = hasSupabaseConfig
  ? createClient(supabaseUrl, supabaseAnonKey, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
  })
  : null;

export async function loadRemoteFinanceData(userId) {
  const { data, error } = await supabase
    .from("user_finance_data")
    .select("data, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data ? { data: data.data, updatedAt: data.updated_at } : null;
}

export async function saveRemoteFinanceData(userId, financeData, updatedAt = new Date().toISOString()) {
  const { error } = await supabase.from("user_finance_data").upsert({
    user_id: userId,
    data: financeData,
    updated_at: updatedAt,
  }, { onConflict: "user_id" });
  if (error) throw error;
}
