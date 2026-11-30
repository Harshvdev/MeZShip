import { createBrowserClient } from "@supabase/ssr";
import {
  createClient as createSupabaseClient,
  type EmailOtpType,
  type Session,
} from "@supabase/supabase-js";

function getSupabaseConfig() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    "placeholder-key";
  return { supabaseUrl, supabaseKey };
}

export function createClient() {
  const { supabaseUrl, supabaseKey } = getSupabaseConfig();
  return createBrowserClient(supabaseUrl, supabaseKey);
}

/**
 * Implicit-flow non-persisting client for email magic links so links work across
 * email app WebViews, different browsers, and devices without needing PKCE cookies.
 */
export function createEmailOtpClient() {
  const { supabaseUrl, supabaseKey } = getSupabaseConfig();
  return createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: {
      flowType: "implicit",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function cleanAuthUrl(url: URL) {
  const queryKeys = ["code", "token_hash", "type", "error", "error_code", "error_description"];
  for (const key of queryKeys) {
    url.searchParams.delete(key);
  }
  const hashStr = url.hash.startsWith("#") ? url.hash.slice(1) : "";
  if (hashStr) {
    const hashParams = new URLSearchParams(hashStr);
    const hashKeys = [
      "access_token",
      "refresh_token",
      "expires_at",
      "expires_in",
      "token_type",
      "type",
      "error",
      "error_code",
      "error_description",
    ];
    for (const key of hashKeys) {
      hashParams.delete(key);
    }
    const nextHash = hashParams.toString();
    url.hash = nextHash ? `#${nextHash}` : "";
  }
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

export async function completeUrlAuthCallback(
  supabase: ReturnType<typeof createClient>
): Promise<{ session: Session | null; sessionError: boolean; urlErrorMessage: string | null }> {
  if (typeof window === "undefined") {
    return { session: null, sessionError: false, urlErrorMessage: null };
  }

  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : "");

  const accessToken = hashParams.get("access_token");
  const refreshToken = hashParams.get("refresh_token");
  if (accessToken && refreshToken) {
    const { data, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    cleanAuthUrl(url);
    if (error || !data?.session) {
      return {
        session: null,
        sessionError: Boolean(error),
        urlErrorMessage: error?.message || "Failed to activate sign-in link.",
      };
    }
    return { session: data.session, sessionError: false, urlErrorMessage: null };
  }

  const tokenHash = url.searchParams.get("token_hash");
  const otpType = url.searchParams.get("type") as EmailOtpType | null;
  if (tokenHash && otpType) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType,
    });
    cleanAuthUrl(url);
    if (error || !data?.session) {
      return {
        session: null,
        sessionError: Boolean(error),
        urlErrorMessage: error?.message || "Email verification link is invalid or expired.",
      };
    }
    return { session: data.session, sessionError: false, urlErrorMessage: null };
  }

  const urlErrDesc =
    url.searchParams.get("error_description") ||
    hashParams.get("error_description") ||
    url.searchParams.get("error") ||
    hashParams.get("error");

  if (urlErrDesc && !url.pathname.startsWith("/auth")) {
    cleanAuthUrl(url);
    return { session: null, sessionError: false, urlErrorMessage: urlErrDesc };
  }

  const { data, error: sessionErr } = await supabase.auth.getSession();
  if (data?.session) {
    if (url.searchParams.has("code")) {
      cleanAuthUrl(url);
    }
    return { session: data.session, sessionError: false, urlErrorMessage: null };
  }

  const code = url.searchParams.get("code");
  if (code) {
    const { data: exchangeData, error: exchangeErr } = await supabase.auth.exchangeCodeForSession(code);
    cleanAuthUrl(url);
    if (!exchangeErr && exchangeData?.session) {
      return { session: exchangeData.session, sessionError: false, urlErrorMessage: null };
    }
    return {
      session: null,
      sessionError: false,
      urlErrorMessage:
        exchangeErr?.message ||
        "Sign-in link expired or was opened in a different browser. Please request a new link.",
    };
  }

  return { session: null, sessionError: Boolean(sessionErr), urlErrorMessage: null };
}
