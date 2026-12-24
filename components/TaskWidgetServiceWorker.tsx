"use client";
import { useEffect } from "react";
import { supabase } from "../lib/supabase";
export default function TaskWidgetServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    async function install() {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        const sendSession = async () => {
          const { data } = await supabase.auth.getSession();
          const token = data.session?.access_token;
          if (!cancelled) {
            const worker = registration.active || registration.waiting || registration.installing;
            if (token) worker?.postMessage({ type: "WEIS_AUTH_TOKEN", token });
            else worker?.postMessage({ type: "WEIS_CLEAR_AUTH_TOKEN" });
          }
        };
        await sendSession();
        navigator.serviceWorker.addEventListener("controllerchange", sendSession);
        const { data: authListener } = supabase.auth.onAuthStateChange(() => { void sendSession(); });
        cleanup = () => {
          navigator.serviceWorker.removeEventListener("controllerchange", sendSession);
          authListener.subscription.unsubscribe();
        };
      } catch (error) { console.warn("WeiS widget service worker registration failed:", error); }
    }
    void install();
    return () => { cancelled = true; cleanup?.(); };
  }, []);
  return null;
}
