const CACHE_KEY = 'hub_preferences';

export interface Preferences {
  theme_mode: 'light' | 'dark' | 'system';
  background_preset: string;
  glass_intensity: 'subtle' | 'balanced' | 'deep';
  accent_color?: string;
  unsplash_photo?: { url: string; photographer: string } | null;
  dashboard_config?: Record<string, unknown>;
}

export function applyPreferences(preferences: Preferences) {
  const root = document.documentElement;
  const dark = preferences.theme_mode === 'dark' || (preferences.theme_mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  root.setAttribute('data-theme-mode', preferences.theme_mode);
  root.setAttribute('data-bg', preferences.background_preset || 'icy_blue');
  root.setAttribute('data-glass', preferences.glass_intensity || 'balanced');
  root.style.setProperty('--accent', preferences.accent_color || '#2563EB');
  root.style.setProperty('--unsplash-image', preferences.unsplash_photo?.url ? `url(${JSON.stringify(preferences.unsplash_photo.url)})` : 'none');
  localStorage.setItem(CACHE_KEY, JSON.stringify(preferences));
}

export function applyCachedPreferences() {
  try {
    const value = localStorage.getItem(CACHE_KEY);
    if (value) applyPreferences(JSON.parse(value) as Preferences);
  } catch {
    localStorage.removeItem(CACHE_KEY);
  }
}

export function watchSystemTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const update = () => {
    if (document.documentElement.getAttribute('data-theme-mode') !== 'system') return;
    try {
      const value = localStorage.getItem(CACHE_KEY);
      if (value) applyPreferences(JSON.parse(value) as Preferences);
    } catch {
      localStorage.removeItem(CACHE_KEY);
    }
  };
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}
