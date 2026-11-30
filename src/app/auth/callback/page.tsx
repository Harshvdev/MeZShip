"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertTriangle } from "lucide-react";
import { createClient, completeUrlAuthCallback } from "@/lib/supabase/client";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    async function handleCallback() {
      const { session, urlErrorMessage } = await completeUrlAuthCallback(supabase);
      if (!active) return;

      if (session) {
        router.replace("/");
        return;
      }

      setErrorMsg(
        urlErrorMessage || "Your sign-in link is invalid or expired. Please request a new link."
      );
    }

    handleCallback();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="h-full h-dvh flex items-center justify-center p-4 bg-ink text-paper font-body">
      <div className="w-full max-w-sm p-6 rounded-2xl bg-surface border border-line shadow-xl text-center space-y-4">
        {errorMsg ? (
          <>
            <div className="w-11 h-11 rounded-xl bg-alert/10 border border-alert/25 text-alert flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h1 className="font-display text-lg font-bold text-paper">Sign-In Link Failed</h1>
            <p className="font-mono text-xs text-ash leading-relaxed">{errorMsg}</p>
            <Link
              href="/auth"
              className="btn-ptt inline-flex items-center justify-center w-full py-2.5 px-4 rounded-xl font-display font-semibold text-sm"
            >
              Back to Sign In
            </Link>
          </>
        ) : (
          <>
            <Loader2 className="w-6 h-6 animate-spin text-signal mx-auto" />
            <p className="font-mono text-xs text-ash">Completing sign-in...</p>
          </>
        )}
      </div>
    </div>
  );
}
