"use client";

import { useState } from "react";
import type { User } from "@/app/page";
import CaptchaField, { type CaptchaChallenge } from "./CaptchaField";

export default function AuthScreen({ onAuth }: { onAuth: (user: User) => void }) {
  const [isLogin, setIsLogin] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [captcha, setCaptcha] = useState<CaptchaChallenge | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [captchaRefresh, setCaptchaRefresh] = useState(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const endpoint = isLogin ? "/api/auth/login" : "/api/auth/register";
      const body = isLogin
        ? { username, password }
        : {
            username,
            password,
            displayName: displayName || username,
            captchaToken: captcha?.token ?? "",
            captchaAnswer,
          };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Произошла ошибка");
        // Captcha tokens are single-use: any failed registration consumed the
        // challenge (or was refused because of it), so always show a new one.
        if (!isLogin) {
          setCaptchaAnswer("");
          setCaptchaRefresh((n) => n + 1);
        }
        return;
      }

      setPassword("");
      setCaptchaAnswer("");
      onAuth(data.user);
    } catch {
      setError("Ошибка соединения");
      if (!isLogin) setCaptchaRefresh((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-dark-900 p-4">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-dark-700 rounded-2xl mb-4 border border-dark-500">
            <svg className="w-10 h-10 text-purple-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-white">Chata</h1>
          <p className="text-gray-500 mt-1">Мессенджер: личные чаты и группы</p>
        </div>

        {/* Form */}
        <div className="bg-dark-800 rounded-2xl border border-dark-600 p-6">
          <h2 className="text-xl font-semibold mb-6 text-center">
            {isLogin ? "Вход" : "Регистрация"}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm text-gray-400 mb-1.5">Логин</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-3 bg-dark-700 border border-dark-500 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 transition-colors"
                placeholder="Введите логин"
                required
                autoComplete="username"
              />
            </div>

            {!isLogin && (
              <div>
                <label className="block text-sm text-gray-400 mb-1.5">Отображаемое имя</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-4 py-3 bg-dark-700 border border-dark-500 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 transition-colors"
                  placeholder="Как вас называть?"
                />
              </div>
            )}

            <div>
              <label className="block text-sm text-gray-400 mb-1.5">Пароль</label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 bg-dark-700 border border-dark-500 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 transition-colors pr-12"
                  placeholder="Введите пароль"
                  required
                  autoComplete={isLogin ? "current-password" : "new-password"}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                >
                  {showPassword ? (
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L6.5 6.5m7.378 7.378L17.5 17.5M3 3l18 18" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {!isLogin && (
              <CaptchaField
                value={captchaAnswer}
                onChange={setCaptchaAnswer}
                onChallengeChange={setCaptcha}
                refreshSignal={captchaRefresh}
                disabled={loading}
              />
            )}

            {error && (
              <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-purple-500 hover:bg-purple-600 disabled:opacity-50 text-white font-medium rounded-xl transition-colors"
            >
              {loading ? "Подключаемся…" : isLogin ? "Войти" : "Зарегистрироваться"}
            </button>
          </form>

          <div className="mt-6 text-center text-sm text-gray-400">
            {isLogin ? "Нет аккаунта?" : "Уже есть аккаунт?"}{" "}
            <button
              onClick={() => {
                setIsLogin(!isLogin);
                setError("");
              }}
              className="text-purple-400 hover:text-purple-300 font-medium"
            >
              {isLogin ? "Регистрация" : "Войти"}
            </button>
          </div>
        </div>

        {/* Android app (Trusted Web Activity wrapper around this site) */}
        <a
          href="https://github.com/ShwepsX007/cha/releases/latest/download/chata.apk"
          className="mt-6 flex items-center justify-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-5 py-4 text-sm font-semibold text-emerald-200 transition hover:border-emerald-400/50 hover:bg-emerald-500/15"
          rel="noopener noreferrer"
        >
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M17.6 9.48l1.84-3.18a.4.4 0 00-.15-.55.4.4 0 00-.54.15l-1.86 3.21a11.3 11.3 0 00-9.78 0L5.25 5.9a.4.4 0 00-.54-.15.4.4 0 00-.15.55L6.4 9.48A10.8 10.8 0 000 19h24a10.8 10.8 0 00-6.4-9.52zM7 15.25a1.1 1.1 0 111.1-1.1A1.1 1.1 0 017 15.25zm10 0a1.1 1.1 0 111.1-1.1 1.1 1.1 0 01-1.1 1.1z" />
          </svg>
          Скачать приложение для Android (APK)
        </a>
        <p className="mt-2 text-center text-[11px] leading-relaxed text-gray-600">
          Приложение открывает этот же чат и поддерживает push-уведомления.
          Если ссылка ещё не работает — сборка APK запускается в GitHub Actions.
        </p>
      </div>
    </div>
  );
}
